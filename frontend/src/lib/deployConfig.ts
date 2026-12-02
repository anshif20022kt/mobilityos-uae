export function resolveViteBase(command: "build" | "serve" | string): string {
  return command === "build" ? "/mobilityos-uae/" : "/";
}
