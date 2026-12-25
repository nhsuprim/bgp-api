// Admin-এ বাছাই করা যায় এমন SMS gateway (console = বন্ধ, শুধু server log)
export const SMS_PROVIDERS = ["console", "bulksmsbd", "alphasms", "http"] as const;
export type SmsProvider = (typeof SMS_PROVIDERS)[number];
