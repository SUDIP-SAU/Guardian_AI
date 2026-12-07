import { Link } from "react-router-dom";
import { BrandShield } from "@/components/BrandShield";

export function Navbar() {
  return (
    <div className="bar">
      <div className="wrap">
        <nav>
          <a className="logo" href="#top" aria-label="Guardian AI">
            <BrandShield size={26} />
            <span style={{ fontWeight: 700, letterSpacing: "-0.02em" }}>Guardian<span style={{ color: "var(--blood)", fontWeight: 400 }}> AI</span></span>
          </a>
          <div className="nl">
            <a className="h" href="#cards">
              How it works
            </a>
            <a className="h" href="#what">
              What it does
            </a>
            <a className="h" href="#faq">
              FAQ
            </a>
            <Link className="h" to="/menu">
              Menu
            </Link>
            <Link className="h" to="/login">
              Admin
            </Link>
            <Link className="pill red" to="/analyze">
              Explore demo
            </Link>
          </div>
        </nav>
      </div>
    </div>
  );
}
