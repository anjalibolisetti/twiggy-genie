import { useEffect, useRef } from 'react';

const STATUS_LABEL = {
  PLACED: 'Placed', ACCEPTED: 'Accepted', PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'Out for delivery', DELIVERED: 'Delivered', CANCELLED: 'Cancelled',
};
const ORDER_STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

export function CartPanel({ cart, onQty, onClear }) {
  const items = cart?.items ?? [];
  return (
    <section className="card side-card cart-card">
      <div className="card-head">
        <div><span className="side-eyebrow">READY WHEN YOU ARE</span><h3>Your cart <span key={cart?.item_count ?? items.length} className="cart-count">{cart?.item_count ?? items.length}</span></h3></div>
        {items.length > 0 && <button className="link" onClick={onClear}>Clear</button>}
      </div>
      {items.length === 0 ? (
        <div className="empty-cart"><span className="empty-cart-icon" aria-hidden="true">＋</span><p>Your cart is waiting for something delicious.</p></div>
      ) : (
        <>
          <div className="cart-restaurant">From <strong>{cart.restaurant?.name}</strong></div>
          {items.map((i) => (
            <div className="line" key={i.dish_id}>
              <div className="grow"><div className="cart-item-name">{i.name}</div><div className="muted small">₹{i.unit_price} each</div></div>
              <div className="qty">
                <button aria-label={`Remove one ${i.name}`} onClick={() => onQty(i.dish_id, i.quantity - 1)}>−</button>
                <span>{i.quantity}</span>
                <button aria-label={`Add one ${i.name}`} onClick={() => onQty(i.dish_id, i.quantity + 1)}>+</button>
              </div>
              <div className="amt">₹{i.line_total}</div>
            </div>
          ))}
          <div className="total"><span>Subtotal</span><strong key={cart.total} className="total-amount">₹{cart.total}</strong></div>
          {cart.eta_minutes != null && <div className="delivery-note">◷ About {cart.eta_minutes} min <span>to {cart.delivery_address}</span></div>}
          {(cart.warnings ?? []).map((w) => <div className="warn-box" key={w}><span aria-hidden="true">!</span>{w}</div>)}
          {(cart.blocking_issues ?? []).map((w) => <div className="error-box" key={w}>{w}</div>)}
        </>
      )}
    </section>
  );
}

export function OrdersPanel({ orders, onCancel, highlightedOrderId = null }) {
  const panel = useRef(null);
  useEffect(() => {
    if (highlightedOrderId == null) return;
    const orderElement = panel.current?.querySelector(`[data-order-id="${highlightedOrderId}"]`);
    orderElement?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'nearest',
    });
  }, [highlightedOrderId, orders]);

  return (
    <section className="card side-card orders-card" ref={panel}>
      <div className="card-head"><div><span className="side-eyebrow">GOOD THINGS ON THE WAY</span><h3>Your orders</h3></div></div>
      {orders.length === 0 && <div className="empty-orders"><span aria-hidden="true">↗</span><p>Your order updates will show up here.</p></div>}
      {orders.map((o) => {
        const current = ORDER_STEPS.indexOf(o.status);
        return (
          <div className={`order${o.order_id === highlightedOrderId ? ' highlighted' : ''}`} data-order-id={o.order_id} key={o.order_id}>
            <div className="order-head">
              <div><strong className="order-restaurant">{o.restaurant.name}</strong><span className="order-number">Order #{o.order_id}</span></div>
              <span className={`pill ${o.status}`}>{STATUS_LABEL[o.status] ?? o.status}</span>
            </div>
            <div className="muted small order-items">{o.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')} <span>· ₹{o.total}</span></div>
            {o.status === 'CANCELLED' ? (
              <div className="order-cancelled">This order was cancelled.</div>
            ) : (
              <div className={`order-progress${o.status === 'DELIVERED' ? ' delivered' : ''}`} aria-label={`Order progress: ${STATUS_LABEL[o.status] ?? o.status}`}>
                <div className="progress-track"><span style={{ width: `${Math.max(0, current) / (ORDER_STEPS.length - 1) * 100}%` }} /></div>
                <div className="progress-labels">{ORDER_STEPS.map((status, index) => <span key={status} className={`${index <= current ? 'reached' : ''}${index === current && o.status !== 'DELIVERED' ? ' current' : ''}`}><i className="progress-dot" />{STATUS_LABEL[status]}</span>)}</div>
              </div>
            )}
            {o.status !== 'DELIVERED' && o.status !== 'CANCELLED' && <div className="eta-line">◷ About {o.eta_minutes_remaining} min left</div>}
            {o.can_cancel && <button className="link danger" onClick={() => onCancel(o.order_id)}>Cancel order</button>}
          </div>
        );
      })}
    </section>
  );
}
