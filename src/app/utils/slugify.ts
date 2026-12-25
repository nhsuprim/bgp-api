export const slugify = (value: string) =>
    value
        .toLowerCase()
        .trim()
        .replace(/&/g, " and ")
        .replace(/[^a-z0-9ঀ-৿]+/g, "-")
        .replace(/^-+|-+$/g, "");
