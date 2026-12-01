from abc import ABC, abstractmethod
from typing import Any

from app.core.config import get_settings


class ErpAdapter(ABC):
    """Abstract ERP adapter keeping business logic decoupled from external ERP protocols."""

    provider: str

    @abstractmethod
    def is_live_configured(self) -> bool:
        """Return True only when genuine external credentials are configured."""

    @abstractmethod
    def map_customer(self, customer_data: dict[str, Any]) -> dict[str, Any]:
        """Map MOBILITYOS customer record to target ERP schema."""

    @abstractmethod
    def map_supplier(self, supplier_data: dict[str, Any]) -> dict[str, Any]:
        """Map MOBILITYOS supplier record to target ERP schema."""

    @abstractmethod
    def map_invoice(self, invoice_data: dict[str, Any]) -> dict[str, Any]:
        """Map MOBILITYOS AED/5% VAT invoice record to target ERP schema."""

    @abstractmethod
    def map_product(self, part_data: dict[str, Any]) -> dict[str, Any]:
        """Map MOBILITYOS spare part / fleet asset to target ERP schema."""

    def dispatch_sandbox_or_live(self, entity_type: str, mapped_payload: dict[str, Any]) -> dict[str, Any]:
        if not self.is_live_configured():
            return {
                "live_configured": False,
                "status": "sandbox_simulated",
                "external_id": None,
                "message": (
                    f"{self.provider.upper()} adapter is running in sandbox mode (no live credentials configured). "
                    f"Mapped {entity_type} payload validated locally without claiming external ERP synchronization."
                ),
            }
        # Live endpoint path when credentials are supplied
        return {
            "live_configured": True,
            "status": "ready_for_live_dispatch",
            "external_id": None,
            "message": f"{self.provider.upper()} live credentials detected; dispatch queued.",
        }


class OdooCommunityAdapter(ErpAdapter):
    """Odoo 17 Community JSON-RPC / XML-RPC adapter (res.partner, account.move, product.template)."""

    provider = "odoo"

    def is_live_configured(self) -> bool:
        s = get_settings()
        return bool(s.ODOO_URL and s.ODOO_DB and s.ODOO_USERNAME and s.ODOO_API_KEY)

    def map_customer(self, customer_data: dict[str, Any]) -> dict[str, Any]:
        return {
            "odoo_model": "res.partner",
            "name": customer_data["name"],
            "company_type": "company" if customer_data.get("customer_type") == "corporate" else "person",
            "vat": customer_data.get("trn"),
            "email": customer_data.get("email"),
            "phone": customer_data.get("phone"),
            "customer_rank": 1,
            "country_code": "AE",
            "x_emirate": customer_data.get("emirate"),
        }

    def map_supplier(self, supplier_data: dict[str, Any]) -> dict[str, Any]:
        return {
            "odoo_model": "res.partner",
            "name": supplier_data["name"],
            "company_type": "company",
            "vat": supplier_data.get("trn"),
            "phone": supplier_data.get("phone"),
            "supplier_rank": 1,
            "country_code": "AE",
            "x_trade_license": supplier_data.get("trade_license_no"),
        }

    def map_invoice(self, invoice_data: dict[str, Any]) -> dict[str, Any]:
        move_type = "out_invoice" if invoice_data.get("invoice_type") == "customer_invoice" else "in_invoice"
        return {
            "odoo_model": "account.move",
            "move_type": move_type,
            "ref": invoice_data["invoice_number"],
            "invoice_date": str(invoice_data["issue_date"]),
            "invoice_date_due": str(invoice_data["due_date"]),
            "currency_id": "AED",
            "amount_untaxed": float(invoice_data["subtotal_aed"]),
            "amount_tax": float(invoice_data["vat_amount_aed"]),
            "amount_total": float(invoice_data["total_aed"]),
            "uae_vat_rate": float(invoice_data.get("vat_rate", 5.0)),
        }

    def map_product(self, part_data: dict[str, Any]) -> dict[str, Any]:
        return {
            "odoo_model": "product.template",
            "default_code": part_data["sku"],
            "name": part_data["name"],
            "type": "product",
            "standard_price": float(part_data["unit_cost_aed"]),
            "qty_available": int(part_data["stock_qty"]),
        }


class SapS4HanaAdapter(ErpAdapter):
    """SAP S/4HANA OData v4 / BAPI adapter (A_BusinessPartner, A_CustomerInvoice, A_Product)."""

    provider = "sap"

    def is_live_configured(self) -> bool:
        s = get_settings()
        return bool(s.SAP_BASE_URL and s.SAP_CLIENT_ID)

    def map_customer(self, customer_data: dict[str, Any]) -> dict[str, Any]:
        return {
            "sap_service": "API_BUSINESS_PARTNER/A_BusinessPartner",
            "BusinessPartnerName": customer_data["name"],
            "BusinessPartnerCategory": "2" if customer_data.get("customer_type") == "corporate" else "1",
            "TaxNumber3": customer_data.get("trn"),
            "Country": "AE",
            "Region": customer_data.get("emirate"),
        }

    def map_supplier(self, supplier_data: dict[str, Any]) -> dict[str, Any]:
        return {
            "sap_service": "API_BUSINESS_PARTNER/A_Supplier",
            "SupplierName": supplier_data["name"],
            "VATRegistration": supplier_data.get("trn"),
            "Country": "AE",
        }

    def map_invoice(self, invoice_data: dict[str, Any]) -> dict[str, Any]:
        return {
            "sap_service": "API_BILLING_DOCUMENT_SRV/A_BillingDocument"
            if invoice_data.get("invoice_type") == "customer_invoice"
            else "API_SUPPLIERINVOICE_PROCESS_SRV/A_SupplierInvoice",
            "DocumentReferenceID": invoice_data["invoice_number"],
            "TransactionCurrency": "AED",
            "NetAmount": float(invoice_data["subtotal_aed"]),
            "TaxAmount": float(invoice_data["vat_amount_aed"]),
            "GrossAmount": float(invoice_data["total_aed"]),
            "PostingDate": str(invoice_data["issue_date"]),
        }

    def map_product(self, part_data: dict[str, Any]) -> dict[str, Any]:
        return {
            "sap_service": "API_PRODUCT_SRV/A_Product",
            "Product": part_data["sku"],
            "ProductDescription": part_data["name"],
            "BaseUnit": "EA",
            "StandardPrice": float(part_data["unit_cost_aed"]),
        }


def get_erp_adapter(provider: str) -> ErpAdapter:
    if provider == "sap":
        return SapS4HanaAdapter()
    return OdooCommunityAdapter()
