import sanitizeHtml from "sanitize-html";

// Rich text editor যা বানায় শুধু সেটুকু রাখি; script/style/event attribute সব বাদ
export const cleanHtml = (html: string) =>
    sanitizeHtml(html, {
        allowedTags: [
            "h2",
            "h3",
            "h4",
            "p",
            "br",
            "strong",
            "b",
            "em",
            "i",
            "u",
            "s",
            "ul",
            "ol",
            "li",
            "blockquote",
            "a",
            "hr",
            "code",
            "pre",
            "table",
            "thead",
            "tbody",
            "tr",
            "th",
            "td",
        ],
        allowedAttributes: { a: ["href", "target", "rel"], th: ["colspan", "rowspan"], td: ["colspan", "rowspan"] },
        allowedSchemes: ["http", "https", "mailto", "tel"],
        transformTags: {
            a: (tagName, attribs) => {
                const href = attribs.href ?? "#";
                // বাইরের link নতুন tab-এ, নিরাপদ rel সহ
                const out: sanitizeHtml.Attributes = /^https?:\/\//i.test(href) ? { href, target: "_blank", rel: "noopener noreferrer" } : { href };
                return { tagName, attribs: out };
            },
        },
    }).trim();
