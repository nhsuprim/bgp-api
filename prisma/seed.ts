import bcrypt from "bcrypt";
import { PrismaClient } from "@prisma/client";
import "dotenv/config";
import { DEFAULT_SETTINGS } from "../src/app/modules/Settings/settings.defaults";
import { slugify } from "../src/app/utils/slugify";

const prisma = new PrismaClient();

// Home Page design-এর mother/child category। বাকি child admin panel থেকে যোগ হবে।
const CATEGORY_TREE: { name: string; children: string[] }[] = [
    { name: "Personalized Item", children: ["Frame", "Mug", "Crystal", "Bottle", "Crest", "Mirror", "Keyring", "Jersey", "Card Print"] },
    { name: "Sports Item", children: [] },
    { name: "Gadget Item", children: [] },
    { name: "Corporate", children: [] },
];

const seedAdmin = async () => {
    const { SEED_ADMIN_NAME, SEED_ADMIN_EMAIL, SEED_ADMIN_PHONE, SEED_ADMIN_PASSWORD } = process.env;
    if (!SEED_ADMIN_EMAIL || !SEED_ADMIN_PASSWORD) {
        console.log("SEED_ADMIN_* not set, skipping admin seed");
        return;
    }
    await prisma.user.upsert({
        where: { email: SEED_ADMIN_EMAIL.toLowerCase() },
        update: {},
        create: {
            name: SEED_ADMIN_NAME || "Admin",
            email: SEED_ADMIN_EMAIL.toLowerCase(),
            phone: SEED_ADMIN_PHONE || null,
            password: await bcrypt.hash(SEED_ADMIN_PASSWORD, 12),
            role: "ADMIN",
            isVerified: true,
        },
    });
    console.log("✅ Admin seeded");
};

const seedSettings = async () => {
    await prisma.siteSetting.upsert({ where: { key: "main" }, update: {}, create: { key: "main", config: DEFAULT_SETTINGS } });
    console.log("✅ Site settings seeded");
};

const seedCategories = async () => {
    if (await prisma.category.count()) {
        console.log("Categories exist, skipping");
        return;
    }
    for (const [i, mother] of CATEGORY_TREE.entries()) {
        const parent = await prisma.category.create({ data: { name: mother.name, slug: slugify(mother.name), parentId: null, order: i } });
        for (const [j, child] of mother.children.entries()) {
            await prisma.category.create({ data: { name: child, slug: slugify(child), parentId: parent.id, order: j } });
        }
    }
    console.log("✅ Categories seeded");
};

const main = async () => {
    await seedAdmin();
    await seedSettings();
    await seedCategories();
};

main()
    .catch((error) => {
        console.error(error);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());
