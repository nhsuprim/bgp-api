import { Router } from "express";
import { authRoutes } from "../modules/Auth/auth.routes";
import { customerRoutes } from "../modules/Customer/customer.routes";
import { addressRoutes } from "../modules/Address/address.routes";
import { newsletterRoutes } from "../modules/Newsletter/newsletter.routes";
import { settingsRoutes } from "../modules/Settings/settings.routes";
import { categoryRoutes } from "../modules/Category/category.routes";
import { bannerRoutes } from "../modules/Banner/banner.routes";
import { pageRoutes } from "../modules/Page/page.routes";
import { productRoutes } from "../modules/Product/product.routes";
import { reviewRoutes } from "../modules/Review/review.routes";
import { productPageRoutes } from "../modules/ProductPage/productPage.routes";
import { customizationRoutes } from "../modules/Customization/customization.routes";
import { orderRoutes } from "../modules/Order/order.routes";
import { analyticsRoutes } from "../modules/Analytics/analytics.routes";
import { couponRoutes } from "../modules/Coupon/coupon.routes";
import { paymentRoutes } from "../modules/Payment/payment.routes";
import { courierRoutes } from "../modules/Courier/courier.routes";
import { integrationRoutes } from "../modules/Integration/integration.routes";
import { billRoutes } from "../modules/Bill/bill.routes";
import { staffRoutes } from "../modules/Staff/staff.routes";
import { blogRoutes, clientRoutes, contentRoutes, supportRoutes, workRoutes } from "../modules/Content/content.routes";

const router = Router();

const moduleRoutes = [
    { path: "/auth", route: authRoutes },
    { path: "/customer", route: customerRoutes },
    { path: "/addresses", route: addressRoutes },
    { path: "/newsletter", route: newsletterRoutes },
    { path: "/settings", route: settingsRoutes },
    { path: "/categories", route: categoryRoutes },
    { path: "/banners", route: bannerRoutes },
    { path: "/pages", route: pageRoutes },
    { path: "/products", route: productRoutes },
    { path: "/reviews", route: reviewRoutes },
    { path: "/product-page", route: productPageRoutes },
    { path: "/customization", route: customizationRoutes },
    { path: "/orders", route: orderRoutes },
    { path: "/analytics", route: analyticsRoutes },
    { path: "/coupons", route: couponRoutes },
    { path: "/payments", route: paymentRoutes },
    { path: "/couriers", route: courierRoutes },
    { path: "/integrations", route: integrationRoutes },
    { path: "/content", route: contentRoutes },
    { path: "/support", route: supportRoutes },
    { path: "/works", route: workRoutes },
    { path: "/clients", route: clientRoutes },
    { path: "/blog", route: blogRoutes },
    { path: "/staff", route: staffRoutes },
    { path: "/bills", route: billRoutes },
];

moduleRoutes.forEach(({ path, route }) => router.use(path, route));

export default router;
