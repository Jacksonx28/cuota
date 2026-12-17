"use client";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCheck, faPrint } from "@fortawesome/free-solid-svg-icons";
export function ReceiptNote({ demo = false }: { demo?: boolean }) {
  return (
    <aside className="receipt-note">
      <div className="receipt-seal">
        <FontAwesomeIcon icon={faCheck} />
      </div>
      <span className="eyebrow">EVERY SHARE HAS A STORY</span>
      <h2>This is the record.</h2>
      <p>
        The purpose, the contributions, and where the money went. A bill
        everyone can come back to.
      </p>
      <p>
        {demo
          ? "This receipt uses sample data to show a completed bill. It is not a real transaction record."
          : "Real contributions and settlements link to Stellar Expert, so you can verify each transaction independently."}
      </p>
      <button
        className="btn btn-quiet"
        type="button"
        onClick={() => window.print()}
      >
        <FontAwesomeIcon icon={faPrint} /> Print receipt
      </button>
    </aside>
  );
}
