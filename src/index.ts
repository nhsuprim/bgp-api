import { Server } from "http";
import app from "./app";
import { env } from "./app/config/env";
import { connectDB, disconnectDB } from "./app/config/db";
import { paymentService } from "./app/modules/Payment/payment.services";
import { courierService } from "./app/modules/Courier/courier.services";
import { ensureDefaultPages } from "./app/modules/Page/page.defaults";
import { startFacebookReviewSync } from "./app/modules/Integration/facebookReviews";
import { ensureOrderEmailDefaults } from "./app/modules/Order/order.email";
import { ensureOrderSettingDefaults } from "./app/modules/Order/order.services";
import { applySiteUpdates } from "./app/utils/siteUpdates";

let server: Server;

const bootstrap = async () => {
    await connectDB();
    // Footer-এর About, Terms ইত্যাদি page না থাকলে একবার বানানো
    await ensureDefaultPages();
    // Order email-এর setting পুরনো database-এ না থাকলে default বসানো
    await ensureOrderEmailDefaults();
    await ensureOrderSettingDefaults();
    await applySiteUpdates().catch((error) => console.error("[Update] site update failed:", error));
    startFacebookReviewSync();
    server = app.listen(env.port, () => {
        console.log(`🚀 Server running on port ${env.port}`);
    });
    // সময়ের মধ্যে pay না হওয়া order cancel, আর courier-এর status আনা
    paymentService.startExpiryJob();
    courierService.startStatusJob();
};

const shutdown = async (signal: string) => {
    console.log(`${signal} received, shutting down`);
    server?.close();
    await disconnectDB();
    process.exit(0);
};

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => {
    console.error("Unhandled rejection:", reason);
});

bootstrap().catch((error) => {
    console.error("Failed to start server:", error);
    process.exit(1);
});
