from fastapi import APIRouter

from app.api.v1 import (
    admin,
    audit,
    auth,
    dashboard,
    health,
    internal_automation,
    organization,
    public,
    security,
    users,
    workspace,
)
from app.modules.ai_agents.router import ai_router, integrations_router
from app.modules.analytics.routers.analytics import router as analytics_router
from app.modules.automation.router import automation_router, documents_router
from app.modules.hr.router import router as hr_router
from app.modules.operations.routers.crm import router as crm_router
from app.modules.operations.routers.finance import router as finance_router
from app.modules.operations.routers.fleet import router as fleet_router
from app.modules.operations.routers.procurement import router as procurement_router
from app.modules.operations.routers.rentals import router as rentals_router
from app.modules.operations.routers.workshop import router as workshop_router
from app.modules.orchestration.router import router as orchestration_router
from app.modules.portal.customer_desk import customer_desk_router
from app.modules.portal.router import portal_router

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(public.router)
api_router.include_router(auth.router)
api_router.include_router(security.router)
api_router.include_router(admin.router)
api_router.include_router(dashboard.router)
api_router.include_router(organization.router)
api_router.include_router(users.router)
api_router.include_router(audit.router)
api_router.include_router(analytics_router)
api_router.include_router(crm_router)
api_router.include_router(fleet_router)
api_router.include_router(rentals_router)
api_router.include_router(finance_router)
api_router.include_router(workshop_router)
api_router.include_router(procurement_router)
api_router.include_router(hr_router)
api_router.include_router(documents_router)
api_router.include_router(automation_router)
api_router.include_router(orchestration_router)
api_router.include_router(ai_router)
api_router.include_router(integrations_router)
api_router.include_router(workspace.router)
api_router.include_router(portal_router)
api_router.include_router(customer_desk_router)
api_router.include_router(internal_automation.router)
