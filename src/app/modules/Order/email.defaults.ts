// schema.prisma-র default-এর মতোই। পুরনো database-এ field না থাকলে এগুলো বসে
export const EMAIL_DEFAULTS = {
    emailOnPlaced: true,
    emailPlacedSubject: "Order {order} placed successfully - bgp.com.bd",
    emailPlacedBody:
        "Dear {name},\n\nThank you for your order! We have received your order {order} and will confirm it soon.\n\nTotal: Tk {total}\nPayment: {payment}\n\nYou can track your order here: {track}",
    emailPlacedItems: true,
    emailOnDelivered: true,
    emailDeliveredSubject: "Your order {order} has been delivered - bgp.com.bd",
    emailDeliveredBody: "Dear {name},\n\nYour order {order} has been delivered successfully. Thank you for shopping with bgp.com.bd!\n\nWe hope you love it. See you again soon.",
    emailDeliveredItems: false,
    emailColor: "#8457a4",
    emailFooter: "bgp.com.bd · 01970-811588 · support@bgp.com.bd",
};
