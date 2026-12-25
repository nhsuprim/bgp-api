import { z } from "zod";
import { SMS_PROVIDERS } from "../../utils/smsProviders";

const secret = z
    .string()
    .trim()
    .max(2000)
    .optional()
    .transform((v) => v || undefined);
const plain = (max: number, re?: RegExp, msg?: string) =>
    z
        .string()
        .trim()
        .max(max)
        .refine((v) => !v || !re || re.test(v), msg ?? "Invalid value")
        .nullish()
        .transform((v) => v || null);

const settings = z
    .object({
        smsProvider: z.enum(SMS_PROVIDERS),
        smsUrlTemplate: plain(500, /^https?:\/\/\S+$/, "SMS URL must start with https://"),
        smsApiKey: secret,
        smsSenderId: plain(40),
        smtpHost: plain(120, /^[a-z0-9.-]+$/i, "Invalid SMTP host"),
        smtpPort: z.number().int().min(1).max(65535).nullable(),
        smtpSecure: z.boolean(),
        smtpUser: plain(120),
        smtpPass: secret,
        mailFrom: plain(160),
        googleClientId: plain(200, /^[\w.-]+\.apps\.googleusercontent\.com$/, "Google Client ID ends with .apps.googleusercontent.com"),
        ga4Id: plain(30, /^G-[A-Z0-9]{4,20}$/, "GA4 ID looks like G-XXXXXXX"),
        gtmId: plain(30, /^GTM-[A-Z0-9]{4,12}$/, "GTM ID looks like GTM-XXXXXX"),
        metaPixelId: plain(30, /^\d{8,20}$/, "Pixel ID is only numbers"),
        metaCapiToken: secret,
        metaTestEventCode: plain(40, /^[A-Z0-9]+$/i),
        fbPageId: plain(40, /^\d{5,30}$/, "Facebook Page ID is only numbers"),
        fbPageToken: secret,
        fbReviewsPositiveOnly: z.boolean().default(true),
        // Tawk.to-র পুরো widget code, chat link বা শুধু "propertyId/widgetId" — যেটাই দিক, id দুটো বের করে রাখি
        tawkId: z
            .string()
            .trim()
            .max(3000)
            .nullish()
            .transform((v, ctx) => {
                if (!v) return null;
                const m = v.match(/([a-f0-9]{24})\/([a-z0-9]{4,20})/i);
                if (!m) {
                    ctx.addIssue({ code: "custom", message: "Paste the Tawk.to widget code or direct chat link" });
                    return z.NEVER;
                }
                return `${m[1]}/${m[2]}`;
            }),
    })
    .superRefine((v, ctx) => {
        if (v.smsProvider === "bulksmsbd" && !v.smsSenderId) ctx.addIssue({ code: "custom", path: ["smsSenderId"], message: "BulkSMSBD needs a Sender ID" });
        if (v.smsProvider === "http" && !v.smsUrlTemplate) ctx.addIssue({ code: "custom", path: ["smsUrlTemplate"], message: "Enter the SMS gateway URL" });
        if (v.smsUrlTemplate && (!v.smsUrlTemplate.includes("{to}") || !v.smsUrlTemplate.includes("{message}")))
            ctx.addIssue({ code: "custom", path: ["smsUrlTemplate"], message: "SMS URL must contain {to} and {message}" });
    });

// Order-এর অটো SMS
const smsText = z.string().trim().max(500, "SMS is too long (max 500 characters)");
const orderSms = z
    .object({
        smsOnPlaced: z.boolean(),
        smsPlacedText: smsText,
        smsOnConfirmed: z.boolean(),
        smsConfirmedText: smsText,
        smsOnDelivered: z.boolean(),
        smsDeliveredText: smsText,
    })
    .superRefine((v, ctx) => {
        if (v.smsOnPlaced && !v.smsPlacedText) ctx.addIssue({ code: "custom", path: ["smsPlacedText"], message: "Write the order placed SMS" });
        if (v.smsOnConfirmed && !v.smsConfirmedText) ctx.addIssue({ code: "custom", path: ["smsConfirmedText"], message: "Write the order confirmed SMS" });
        if (v.smsOnDelivered && !v.smsDeliveredText) ctx.addIssue({ code: "custom", path: ["smsDeliveredText"], message: "Write the thank you SMS" });
    });
export type OrderSmsInput = z.infer<typeof orderSms>;

// Order-এর অটো Email (ডিজাইন admin panel থেকে)
const subject = z.string().trim().max(200, "Subject is too long (max 200 characters)");
const body = z.string().trim().max(5000, "Email is too long (max 5000 characters)");
const orderEmail = z
    .object({
        emailOnPlaced: z.boolean(),
        emailPlacedSubject: subject,
        emailPlacedBody: body,
        emailPlacedItems: z.boolean(),
        emailOnDelivered: z.boolean(),
        emailDeliveredSubject: subject,
        emailDeliveredBody: body,
        emailDeliveredItems: z.boolean(),
        emailColor: z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Invalid color"),
        emailFooter: z.string().trim().max(500, "Footer is too long (max 500 characters)"),
    })
    .superRefine((v, ctx) => {
        if (v.emailOnPlaced && !v.emailPlacedSubject) ctx.addIssue({ code: "custom", path: ["emailPlacedSubject"], message: "Write the order placed email subject" });
        if (v.emailOnPlaced && !v.emailPlacedBody) ctx.addIssue({ code: "custom", path: ["emailPlacedBody"], message: "Write the order placed email" });
        if (v.emailOnDelivered && !v.emailDeliveredSubject) ctx.addIssue({ code: "custom", path: ["emailDeliveredSubject"], message: "Write the delivered email subject" });
        if (v.emailOnDelivered && !v.emailDeliveredBody) ctx.addIssue({ code: "custom", path: ["emailDeliveredBody"], message: "Write the delivered email" });
    });
export type OrderEmailInput = z.infer<typeof orderEmail>;

// Preview/Test: এখনো Save না করা ডিজাইন দিয়েই
const emailTemplate = z.object({
    subject,
    body,
    showItems: z.boolean(),
    color: z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Invalid color"),
    footer: z.string().trim().max(500),
});
const orderEmailPreview = z.object({ template: emailTemplate });
const orderEmailTest = z.object({ template: emailTemplate, to: z.email("Enter a valid email") });

const testEmail = z.object({ to: z.email("Enter a valid email") });
const testSms = z.object({
    to: z
        .string()
        .trim()
        .regex(/^01[3-9]\d{8}$/, "Use 01XXXXXXXXX"),
});

export const integrationValidation = { settings, orderSms, orderEmail, orderEmailPreview, orderEmailTest, testEmail, testSms };
export type IntegrationInput = z.infer<typeof settings>;
