import { useEffect } from 'react';

export default function OrderSuccessModal({ order, onTrack, onClose }) {
  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  if (!order) return null;
  return (
    <div className="modal-bg success-backdrop" onClick={onClose}>
      <section className="card modal order-success" role="dialog" aria-modal="true" aria-labelledby="order-success-title" onClick={(event) => event.stopPropagation()}>
        <button className="success-close" type="button" onClick={onClose} aria-label="Close order confirmation">×</button>
        <div className="success-check-wrap" aria-hidden="true"><span className="success-ring" /><span className="success-check"><svg viewBox="0 0 32 32"><path d="m8 16.5 5.2 5.2L24 10.8" /></svg></span></div>
        <span className="success-kicker">A DELICIOUS CHOICE</span>
        <h2 id="order-success-title">Order placed successfully!</h2>
        <p className="success-subtitle">Your restaurant is getting everything ready.</p>

        <div className="success-summary">
          <div className="success-summary-top"><span>ORDER SUMMARY</span><span className="pill PLACED">PLACED</span></div>
          <div className="success-restaurant">{order.restaurant?.name ?? 'Your restaurant'}</div>
          <div className="success-details">
            <div><span>Order ID</span><strong>#{order.order_id}</strong></div>
            <div><span>Total</span><strong>₹{order.total}</strong></div>
            <div><span>Estimated delivery</span><strong>About {order.eta_minutes} min</strong></div>
          </div>
        </div>

        <div className="success-actions">
          <button className="btn primary" onClick={() => onTrack(order.order_id)}>Track order <span aria-hidden="true">→</span></button>
          <button className="btn ghost" onClick={onClose}>Keep chatting</button>
        </div>
        <span className="success-party" aria-hidden="true">&#x1F389;</span>
      </section>
    </div>
  );
}
