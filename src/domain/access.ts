/** Who may open which part of the admin. Used by the page guards and by every link to them, so nobody is sent to a page they can't open. */
import type { StaffRole } from "@/types/rows";

export const MANAGER_ROLES: readonly StaffRole[] = ["owner", "manager"];
/** Chefs open the menu to mark dishes sold out. */
export const MENU_ROLES: readonly StaffRole[] = ["owner", "manager", "chef"];
