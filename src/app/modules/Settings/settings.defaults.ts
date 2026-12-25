import { DEFAULT_SEO, SettingsConfig } from "./settings.validation";

// Home Page design (PDF) থেকে নেওয়া প্রাথমিক মান। Admin panel থেকে সব বদলানো যায়।
export const DEFAULT_SETTINGS: SettingsConfig = {
    topBar: {
        leftLinks: [
            { label: "Home", href: "/" },
            { label: "Blog", href: "/blog" },
            { label: "Support", href: "/support" },
        ],
        rightLinks: [{ label: "Track Order", href: "/track-order" }],
        phone: "01970-811588",
    },
    contact: { phone: "+8801970811588", email: "support@bgp.com.bd", address: "88, West Dholaipar, Dhaka." },
    socialLinks: [],
    features: [
        { icon: "send", title: "Quick & Fast Processing", subtitle: "Dispatch in 48 hours, Delivery in 3-7 days", color: "#b0806e" },
        { icon: "truck", title: "Free Shipping", subtitle: "All orders above 2,500 BDT", color: "#b0806e" },
        { icon: "dollar", title: "Lowest Price", subtitle: "Our price is reasonable", color: "#b0806e" },
        { icon: "lock", title: "Secured Website", subtitle: "Our website is secured by SSL", color: "#b0806e" },
    ],
    footerColumns: [
        {
            title: "Information",
            links: [
                { label: "Delivery Information", href: "/delivery-information" },
                { label: "Refund & Return Policy", href: "/return-policy" },
                { label: "Terms & Conditions", href: "/terms" },
                { label: "Frequently Asked Questions", href: "/faq" },
            ],
        },
        {
            title: "Customer Service",
            links: [
                { label: "About Us", href: "/about" },
                { label: "Contact Us", href: "/support" },
                { label: "Site Map", href: "/site-map" },
                { label: "Support Blog", href: "/blog" },
            ],
        },
        {
            title: "My Account",
            links: [
                { label: "My Account", href: "/dashboard" },
                { label: "Login", href: "/signin" },
                { label: "Register", href: "/register" },
                { label: "Track Order", href: "/track-order" },
            ],
        },
    ],
    paymentMethods: ["mastercard", "visa", "paypal"],
    copyright: "Copyright © {year} Bangladesh Gift Portal",
    colors: { topBarBg: "#2b2d30", footerBg: "#2b2d30", accent: "#ee3568" },
    seo: DEFAULT_SEO,
};
