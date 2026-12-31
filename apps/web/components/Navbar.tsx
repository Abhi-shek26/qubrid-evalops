"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { clearToken, getToken } from "../lib-api";

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [loggedIn, setLoggedIn] = useState(false);

  useEffect(() => {
    setLoggedIn(getToken() !== null);
  }, [pathname]);

  function logout() {
    clearToken();
    router.push("/login");
  }

  const publicLinks = [
    { href: "/", label: "Home" },
    { href: "/login", label: "Login" },
    { href: "/register", label: "Sign up" },
  ];
  const privateLinks = [
    { href: "/", label: "Home" },
    { href: "/dashboard", label: "Dashboard" },

  ];
  const links = [...(loggedIn ? privateLinks : publicLinks), {href:"/demo",label:"Demo"}];

  return (
    <header className="nav">
      <div className="nav-inner">
        <Link href={loggedIn ? "/dashboard" : "/"} className="brand">
          <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="9" fill="#74e2c6"/>
            <path d="M6 17h5l3-8 4 14 3-9 2 3h3" stroke="#0a2025" strokeWidth="2.5" strokeLinejoin="round" fill="none"/>
          </svg>
          <span>Qubrid EvalOps</span>
        </Link>
        <nav className="nav-links">
          {links.map((l) => (
            <Link key={l.href} href={l.href} aria-current={pathname===l.href?"page":undefined} className={pathname === l.href ? "active" : ""}>
              {l.label}
            </Link>
          ))}
          {loggedIn && (
            <button className="btn btn-ghost btn-sm" onClick={logout}>
              Logout
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
