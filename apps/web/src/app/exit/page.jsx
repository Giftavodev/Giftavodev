"use client";
import dynamic from "next/dynamic";
import "@/dashboard/dashboard.css";
const ExitKit = dynamic(() => import("@/dashboard/ExitKit"), {
  ssr: false,
  loading: () => <div className="dash" />,
});
export default function Exit() {
  return <ExitKit />;
}
