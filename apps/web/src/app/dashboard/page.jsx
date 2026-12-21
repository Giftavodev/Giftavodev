"use client";
import dynamic from "next/dynamic";
import "@/dashboard/dashboard.css";
const App = dynamic(() => import("@/dashboard/App"), {
  ssr: false,
  loading: () => <div className="dash" />,
});
export default function Dashboard() {
  return <App />;
}
