import { useEffect } from "react";
import "@/styles/pages.css";
import { useLocation } from "wouter";
import { siteConfig } from "@/config/siteConfig";

// Hosting answers this path with HTTP 404 while still serving the app.
const NOT_FOUND_PATH = "/404";

export default function NotFound() {
  const [, setLocation] = useLocation();
  const notFound = siteConfig.notFound;

  useEffect(() => {
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex";
    document.head.appendChild(robots);

    if (window.location.pathname.replace(/\/$/, "") !== NOT_FOUND_PATH) {
      window.location.replace(NOT_FOUND_PATH);
    }

    return () => robots.remove();
  }, []);

  return (
    <main className="nf" dir="rtl">
      <div className="nf-orbit" aria-hidden="true"><i /><i /></div>
      <p className="nf-code" aria-hidden="true">404</p>
      <h1>{notFound.title}</h1>
      <p>{notFound.body}</p>
      <div className="nf-actions">
        <button type="button" onClick={() => setLocation("/")}>{notFound.cta}</button>
        <button type="button" className="ghost" onClick={() => setLocation("/templates")}>قوالب السيرفرات</button>
        <button type="button" className="ghost" onClick={() => setLocation("/dashboard")}>لوحة التحكم</button>
      </div>
    </main>
  );
}
