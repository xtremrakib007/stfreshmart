// Types for staff-roles.js, which the website imports (src/lib/staff-roles.ts).
export type StaffRole = 'sr' | 'office' | 'rm' | 'storeman' | 'delivery';
type Profile = {role?: string; staffRole?: string; active?: boolean} | null | undefined;
export const STAFF_ROLES: Record<StaffRole, string>;
export const DEFAULT_STAFF_ROLE: StaffRole;
export function staffRoleOf(profile: Profile): StaffRole | '';
export function tabsFor(profile: Profile): string[] | null;
export function canMoveOrder(profile: Profile, to: string): boolean;
export function canChat(profile: Profile): boolean;
