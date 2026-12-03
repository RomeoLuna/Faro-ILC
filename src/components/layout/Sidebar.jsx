'use client';
// components/layout/Sidebar.jsx
// =========================================================================
// SIDEBAR PERSISTENTE (Client Component) — Sprint 36 (3 secciones)
// -------------------------------------------------------------------------
// Estructura:
//   1. Marca AB
//   2. <SectionSwitcher /> — tarjetas Envasado / Ingeniería / Calidad
//   3. Menú dinámico según la sección activa (detectada por la ruta)
//   4. Bloque "Compartido" (Certificados, Catálogo de Patrones)
//   5. Bloque "Administración" — CONDICIONAL: sólo visible para role=admin
//
// La sección activa se infiere del pathname:
//   /envasado/*   → menú Envasado
//   /ingenieria/* → menú Ingeniería
//   /calidad/*    → menú Calidad
//   /certificados, /catalogos, /admin → mantiene la última (default envasado)
// =========================================================================

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import SectionSwitcher from './SectionSwitcher';
import { useUser } from '@/components/auth/UserProvider';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { withFaroStatusAll, attachPlanDates } from '@/lib/posStatus';

// Mapas de navegación por sección. Centralizados aquí para que agregar
// nuevas páginas sea un solo edit.
const NAV = {
  envasado: [
    { href: '/envasado',            label: 'Faro Envasado',     badge: { count: 'total',   tone: 'env' } },
    { href: '/envasado/backlog',    label: 'Backlog y Alertas', badge: { count: 'backlog' } },
    { href: '/envasado/cronograma', label: 'Cronograma', badge: { text: 'NEW', tone: 'amber' } },
  ],
  ingenieria: [
    { href: '/ingenieria',            label: 'Faro Ingeniería',      badge: { count: 'total',   tone: 'eng' } },
    { href: '/ingenieria/backlog',    label: 'Backlog Ingeniería',   badge: { count: 'backlog' } },
    { href: '/ingenieria/tendencias', label: 'Tendencias por Sensor' },
  ],
  calidad: [
    { href: '/calidad',            label: 'Faro Calidad',        badge: { count: 'total',   tone: 'qual' } },
    { href: '/calidad/backlog',    label: 'Backlog Calidad',     badge: { count: 'backlog' } },
    { href: '/calidad/cronograma', label: 'Cronograma Calidad',  badge: { text: 'NEW', tone: 'amber' } },
  ],
};

const SHARED = [
  { href: '/certificados', label: 'Certificados' },
  { href: '/catalogos',    label: 'Catálogo de Patrones' },
  { href: '/herramientas', label: 'Herramientas CSV' },
  { href: '/etiquetas',    label: 'Etiquetas Calib.' },
];

function badgeClass(tone) {
  const map = {
    env:   'bg-brand-env/20 text-brand-env',
    eng:   'bg-brand-eng/20 text-brand-eng',
    qual:  'bg-brand-qual/20 text-brand-qual',
    fail:  'bg-brand-fail text-white',
    warn:  'bg-brand-warn text-white',
    amber: 'bg-brand-amber text-black font-bold',
  };
  return `ml-auto text-[10px] px-1.5 py-0.5 rounded ${map[tone] || map.env}`;
}

function NavLink({ href, label, badge, exact = false }) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname.startsWith(href);

  return (
    <Link
      href={href}
      className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13.5px] transition ${
        active
          ? 'nav-active bg-brand-graphite text-white'
          : 'text-neutral-300 hover:bg-brand-graphite hover:text-white'
      }`}
    >
      <span>{label}</span>
      {badge && badge.text !== '' && badge.text != null && (
        <span className={badgeClass(badge.tone)} title={badge.title || undefined}>{badge.text}</span>
      )}
    </Link>
  );
}

// ─── Link especializado para el bloque Admin (incluye ícono) ────────────
function AdminNavLink({ href, label }) {
  const pathname = usePathname();
  const active = pathname.startsWith(href);

  return (
    <Link
      href={href}
      className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13.5px] transition ${
        active
          ? 'nav-active bg-brand-graphite text-white'
          : 'text-neutral-300 hover:bg-brand-graphite hover:text-white'
      }`}
    >
      {/* Ícono de escudo con check (seguridad / acceso protegido) */}
      <svg
        className="w-4 h-4 shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <polyline points="9 12 11 14 15 10" />
      </svg>
      <span>{label}</span>
      <span className="ml-auto text-[10px] bg-brand-amber/20 text-brand-amber px-1.5 py-0.5 rounded font-bold uppercase tracking-wider">
        Admin
      </span>
    </Link>
  );
}

// ─── Contadores dinámicos (Sprint 51) ───────────────────────────────────
// Antes los números del menú estaban escritos fijos (86, 4, 132, 7, 271).
// Ahora se calculan con la MISMA regla del Faro (lib/posStatus):
//   total   = POS activas de la sección
//   backlog = Vencidas + Próximas a vencer (lo que muestra la página Backlog)
// Se recalcula al cambiar de sección y cada 5 minutos.
function useSectionCounts(section) {
  const [counts, setCounts] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = createSupabaseBrowserClient();

    async function load() {
      const { data, error } = await supabase
        .from('maintenance_positions_view')
        .select('section, status, next_sap_date, last_noti_date, frequency_months, sap_open_wo')
        .eq('section', section)
        .eq('active', true);
      if (cancelled) return;
      if (error || !data) { setCounts(null); return; }
      const withPlan = await attachPlanDates(supabase, data);
      if (cancelled) return;
      const rows = withFaroStatusAll(withPlan);
      const vencidos = rows.filter((p) => p.status === 'VENCIDO').length;
      const proximos = rows.filter((p) => p.status === 'PROXIMO_7').length;
      setCounts({ total: rows.length, vencidos, proximos });
    }

    load();
    const t = setInterval(load, 5 * 60 * 1000);
    return () => { cancelled = true; clearInterval(t); };
  }, [section]);

  return counts;
}

function resolveBadge(badge, counts) {
  if (!badge || !badge.count) return badge;
  if (!counts) return null; // cargando → sin número (mejor nada que uno falso)
  if (badge.count === 'total') {
    return { text: String(counts.total), tone: badge.tone };
  }
  // backlog
  const n = counts.vencidos + counts.proximos;
  if (n === 0) return null;
  return {
    text: String(n),
    tone: counts.vencidos > 0 ? 'fail' : 'warn',
    title: `${counts.vencidos} vencida${counts.vencidos !== 1 ? 's' : ''} · ${counts.proximos} próxima${counts.proximos !== 1 ? 's' : ''} a vencer`,
  };
}

export default function Sidebar() {
  const pathname = usePathname();
  // Sprint 36: 3 secciones — detección por prefijo de ruta.
  let section = 'envasado';
  if (pathname.startsWith('/ingenieria')) section = 'ingenieria';
  else if (pathname.startsWith('/calidad')) section = 'calidad';
  const counts = useSectionCounts(section);
  const links = NAV[section].map((l) => ({ ...l, badge: resolveBadge(l.badge, counts) }));

  // Lectura del profile para gating del bloque Admin
  const ctx = useUser();
  const isAdmin = ctx?.profile?.role === 'admin';

  return (
    <aside className="bg-brand-ink text-white flex flex-col sticky top-0 h-screen">
      {/* Marca */}
      <div className="px-5 pt-5 pb-4 border-b border-brand-line/60 flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-brand-amber text-black grid place-items-center font-extrabold text-lg">
          AB
        </div>
        <div>
          <div className="text-[13px] font-bold tracking-wide leading-tight">CALIBRACIONES</div>
          <div className="text-[11px] text-neutral-400">LC Beer El Salvador · v2</div>
        </div>
      </div>

      {/* Switcher de sección (bifurcación visual) */}
      <SectionSwitcher activeSection={section} />

      {/* Menú dinámico */}
      <nav className="flex-1 px-3 py-3 overflow-y-auto hide-scrollbar">
        <div className="text-[10px] uppercase tracking-[0.12em] text-neutral-500 px-3 pt-2 pb-1">
          {section === 'envasado'
            ? 'Envasado · Operación'
            : section === 'ingenieria'
              ? 'Ingeniería · Operación'
              : 'Calidad · Operación'}
        </div>

        <div className="space-y-0.5">
          {links.map((l) => (
            <NavLink key={l.href} {...l} exact={l.href === `/${section}`} />
          ))}
        </div>

        {/* Bloque compartido */}
        <div className="mt-4 pt-3 border-t border-brand-line/60 space-y-0.5">
          <div className="text-[10px] uppercase tracking-[0.12em] text-neutral-500 px-3 pt-2 pb-1">
            Compartido
          </div>
          {SHARED.map((l) => (
            <NavLink key={l.href} {...l} />
          ))}
        </div>

        {/* Bloque Administración — sólo visible para role=admin */}
        {isAdmin && (
          <div className="mt-4 pt-3 border-t border-brand-line/60 space-y-0.5">
            <div className="text-[10px] uppercase tracking-[0.12em] text-neutral-500 px-3 pt-2 pb-1">
              Administración
            </div>
            <AdminNavLink href="/admin" label="Administración" />
          </div>
        )}
      </nav>

      {/* Footer */}
      <div className="px-5 py-3 border-t border-brand-line/60 text-[11px] text-neutral-400">
        <span className="inline-block w-1.5 h-1.5 rounded-full bg-brand-pass mr-1.5"></span>
        Backend pausado · UI v2
      </div>
    </aside>
  );
}