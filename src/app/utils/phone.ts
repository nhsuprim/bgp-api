// BD mobile: 01XXXXXXXXX (11 digit)। +880 / 880 prefix কেটে normalize করা হয়।
export const BD_PHONE_REGEX = /^01[3-9]\d{8}$/;

export const normalizePhone = (value: string) => {
    const digits = value.replace(/[^\d]/g, "");
    if (digits.startsWith("880")) return `0${digits.slice(3)}`;
    return digits;
};

export const isEmail = (value: string) => value.includes("@");

export const maskEmail = (email: string) => {
    const [name, domain] = email.split("@");
    if (!domain) return email;
    const visible = name.slice(0, Math.min(2, name.length));
    return `${visible}${"*".repeat(Math.max(name.length - visible.length, 3))}@${domain}`;
};

export const maskPhone = (phone: string) => (phone.length >= 11 ? `${phone.slice(0, 5)}***${phone.slice(-3)}` : phone);
