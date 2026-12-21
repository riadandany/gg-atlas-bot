import { useEffect } from "react";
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
    <main className="kin-notfound">
      <section className="kin-notfound__card" aria-labelledby="notfound-title">
        <p className="kin-notfound__code" aria-hidden="true">
          {notFound.code}
        </p>
        <h1 className="kin-modal__title" id="notfound-title">
          {notFound.title}
        </h1>
        <p className="kin-modal__sub">{notFound.body}</p>
        <button
          type="button"
          className="kin-btn kin-btn--primary"
          onClick={() => setLocation("/")}
        >
          {notFound.cta}
        </button>
      </section>
    </main>
  );
}
