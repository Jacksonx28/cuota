import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faReceipt } from "@fortawesome/free-solid-svg-icons";

export default function NotFound() {
  return (
    <div className="narrow" style={{ paddingTop: 64 }}>
      <div className="state-card">
        <FontAwesomeIcon
          icon={faReceipt}
          className="state-icon"
          aria-hidden="true"
        />
        <div className="error-code">404 / PAGE NOT FOUND</div>
        <h1 style={{ fontSize: 32 }}>A little off the path.</h1>
        <p>
          The page you asked for does not exist. If someone sent you a Cuota
          link, check that the whole link copied across.
        </p>
        <p style={{ marginTop: 20 }}>
          <Link href="/" className="btn btn-primary">
            Back to Cuota
          </Link>
        </p>
      </div>
    </div>
  );
}
