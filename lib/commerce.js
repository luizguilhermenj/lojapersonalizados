export const cents = value => Math.round(value * 100);
export const couponCode = value => typeof value === 'string' ? value.trim().toUpperCase() : '';
export const validCouponCode = code => /^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code);

export function productSubtotal(cart) {
  return cart.reduce((sum, { product, quantity }) => sum + cents(product.price) * quantity, 0);
}

export function couponDiscount(coupon, subtotal, units) {
  const discount = coupon.type === 'percent' ? Math.round(subtotal * coupon.value / 100) : coupon.value;
  return discount >= 1 && discount <= subtotal - units ? discount : null;
}

// Maintain positive unit prices and reconcile exactly to the discounted subtotal.
export function paymentItems(items, discount) {
  const available = items.reduce((sum, item) => sum + (cents(item.unitPrice) - 1) * item.quantity, 0);
  let cumulative = 0;
  let assigned = 0;
  return items.flatMap((item, index) => {
    const unit = cents(item.unitPrice);
    cumulative += (unit - 1) * item.quantity;
    const target = discount ? Number(BigInt(discount) * BigInt(cumulative) / BigInt(available)) : 0;
    const lineDiscount = target - assigned;
    assigned = target;
    const base = unit - Math.floor(lineDiscount / item.quantity);
    const extra = lineDiscount % item.quantity;
    const itemId = [item.variationId || item.productId, item.sizeId].filter(Boolean).join('-');
    const build = (price, quantity, suffix) => ({
      id: discount ? `${itemId}-${index}-${suffix}` : itemId,
      title: item.name, quantity, currency_id: 'BRL', unit_price: price / 100
    });
    return [build(base, item.quantity - extra, 1), ...(extra ? [build(base - 1, extra, 2)] : [])];
  });
}
