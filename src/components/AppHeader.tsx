import { useEffect, useRef } from "react";
import {
  APP_NAV_ITEMS,
  appPageHref,
  type AppPage
} from "../navigation";

export default function AppHeader({
  page,
  accountLabel,
  onSignOut
}: {
  page: AppPage;
  accountLabel: string;
  onSignOut: () => void;
}) {
  const nav = useRef<HTMLElement>(null);
  // Am Handy ist die Leiste breiter als der Bildschirm: den aktiven Punkt in Sicht rücken.
  useEffect(() => {
    const active = nav.current?.querySelector<HTMLElement>(".active");
    if (nav.current && active) nav.current.scrollLeft = active.offsetLeft - (nav.current.clientWidth - active.offsetWidth) / 2;
  }, [page]);

  return (
    <header className="topbar">
      <a
        className="logo"
        href={appPageHref("home")}
        aria-label="Arcane Decksmith Startseite"
      >
        <img
          src="./ad_logo_192.png"
          alt="Arcane Decksmith Logo"
        />
        Arcane Decksmith
      </a>

      <nav ref={nav} aria-label="Hauptnavigation">
        {APP_NAV_ITEMS.map(item => (
          <a
            key={item.page}
            className={
              page === item.page
                ? "nav active"
                : "nav"
            }
            href={appPageHref(item.page)}
            aria-current={
              page === item.page
                ? "page"
                : undefined
            }
          >
            {item.label}
          </a>
        ))}
      </nav>

      <div className="userbox">
        <span>{accountLabel}</span>

        <button onClick={onSignOut}>
          Abmelden
        </button>
      </div>
    </header>
  );
}
