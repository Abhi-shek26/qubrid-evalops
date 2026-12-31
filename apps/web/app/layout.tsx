import "./globals.css";
import "./workspace.css";
import type { ReactNode } from "react";
import type { Metadata } from "next";
import Navbar from "../components/Navbar";

export const metadata: Metadata = {
  title: "Qubrid EvalOps — Regression testing for AI apps",
  description:
    "Versioned evaluation datasets, multi-evaluator scoring, baseline regression detection and CI quality gates for Qubrid-powered AI applications.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Navbar />
        {children}
      </body>
    </html>
  );
}
