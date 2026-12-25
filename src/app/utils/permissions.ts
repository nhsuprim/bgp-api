import { Role } from "@prisma/client";

export const PERMISSIONS = {
    PROFILE_MANAGE: "PROFILE_MANAGE",
    ADDRESS_MANAGE: "ADDRESS_MANAGE",
    ORDER_VIEW_OWN: "ORDER_VIEW_OWN",
    WISHLIST_VIEW_OWN: "WISHLIST_VIEW_OWN",
    SETTINGS_MANAGE: "SETTINGS_MANAGE",
    CATEGORY_MANAGE: "CATEGORY_MANAGE",
    BANNER_MANAGE: "BANNER_MANAGE",
    PAGE_MANAGE: "PAGE_MANAGE",
    PRODUCT_MANAGE: "PRODUCT_MANAGE",
    REVIEW_MANAGE: "REVIEW_MANAGE",
    REVIEW_WRITE: "REVIEW_WRITE",
    ORDER_MANAGE: "ORDER_MANAGE",
    REPORT_VIEW: "REPORT_VIEW",
    COUPON_MANAGE: "COUPON_MANAGE",
    // bKash/Nagad আর courier-এর API key বসানো
    INTEGRATION_MANAGE: "INTEGRATION_MANAGE",
    // Blog, notice, recent work, clients, support page-এর লেখা
    CONTENT_MANAGE: "CONTENT_MANAGE",
    // Support page-এ আসা message দেখা
    CONTACT_MANAGE: "CONTACT_MANAGE",
    // হাতে বানানো bill আর challan
    BILL_MANAGE: "BILL_MANAGE",
    // Staff account আর role বানানো, password বদলানো (শুধু ADMIN, কাউকে দেওয়া যায় না)
    STAFF_MANAGE: "STAFF_MANAGE",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const CUSTOMER_PERMISSIONS: PermissionKey[] = [
    PERMISSIONS.PROFILE_MANAGE,
    PERMISSIONS.ADDRESS_MANAGE,
    PERMISSIONS.ORDER_VIEW_OWN,
    PERMISSIONS.WISHLIST_VIEW_OWN,
    PERMISSIONS.REVIEW_WRITE,
];

// Staff role-এ যেগুলো দেওয়া যায়। API key (INTEGRATION_MANAGE) আর staff manage শুধু ADMIN-এর।
export const STAFF_ASSIGNABLE: PermissionKey[] = [
    PERMISSIONS.ORDER_MANAGE,
    PERMISSIONS.REPORT_VIEW,
    PERMISSIONS.PRODUCT_MANAGE,
    PERMISSIONS.CATEGORY_MANAGE,
    PERMISSIONS.REVIEW_MANAGE,
    PERMISSIONS.COUPON_MANAGE,
    PERMISSIONS.BANNER_MANAGE,
    PERMISSIONS.SETTINGS_MANAGE,
    PERMISSIONS.PAGE_MANAGE,
    PERMISSIONS.CONTENT_MANAGE,
    PERMISSIONS.CONTACT_MANAGE,
    PERMISSIONS.BILL_MANAGE,
];

// ADMIN সব permission পায় ("*"); STAFF-এর permission database-এ (StaffRole), তাই এখানে খালি
export const ROLE_PERMISSIONS: Record<Role, PermissionKey[] | "*"> = {
    CUSTOMER: CUSTOMER_PERMISSIONS,
    ADMIN: "*",
    STAFF: [],
};

export const hasPermission = (role: Role, key: PermissionKey) => {
    const allowed = ROLE_PERMISSIONS[role];
    return allowed === "*" || allowed.includes(key);
};

// Role-এ রাখা পুরনো/অচেনা key বাদ দিয়ে শুধু দেওয়া যায় এমনগুলো
export const cleanStaffPermissions = (keys: string[]) => STAFF_ASSIGNABLE.filter((k) => keys.includes(k));
