// Super administrators use the unified sidebar. Existing store URLs remain valid.
export const storePath = (page = "overview", role) => {
  const base = role === "super_admin" ? "/admin/store" : "/admin";
  return page === "overview" ? base : base + "/" + page;
};

export function studioRoute(path, role) {
  const parts = path.split("/").filter(Boolean);
  if (parts[0] !== "admin" || parts.length > 3) return null;
  const [, section, child] = parts;
  if (role === "super_admin") {
    if (!section) return { area: "console", page: "super" };
    if (section === "super") return null;
    if (["admins", "audit", "roles", "security", "backup", "stores", "firebase-rules"].includes(section))
      return child ? null : { area: "console", page: section };
    if (section === "store") {
      if (["admins", "audit", "roles", "security", "backup", "stores", "firebase-rules", "super", "store"].includes(child)) return null;
      return { area: "store", page: child || "overview" };
    }
    // Keep previously shared store links working.
    return child ? null : { area: "store", page: section };
  }
  if (role !== "admin" || child || ["admins", "audit", "roles", "security", "backup", "stores", "firebase-rules", "store", "super"].includes(section)) return null;
  return { area: "store", page: section || "overview" };
}
