import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Archive, BadgeCheck, Car, Check, ChevronDown, CircleAlert, CircleDollarSign, ClipboardPaste, Clock, Compass, DatabaseBackup, FileDown, Footprints, Funnel, Glasses, Globe, House as HomeIcon, ImagePlus, LayoutGrid, List, Megaphone, Moon, Package, Palette, Pin, Plus, RectangleHorizontal, Rows2, ShieldCheck, Shirt, ShoppingBag, SlidersHorizontal, Sun, Trash2, TrendingUp, Truck, Watch } from "lucide-react";
import { AccountCard, FingerprintControl, SignOutCard } from "@/lib/auth/gates";
import { daysHeld, dollarsToCents, effectiveCostCents, emptyInput, money, priceCutCents, PROBLEMS, profitOf, STATUS_LABEL, STATUSES, todayISO, unitProfitCents, type Ad, type Piece, type PieceInput, type Status } from "@/lib/ventory/model";
import { buildAdvice } from "@/lib/ventory/advisor";
import { AdvisorView, type AdviceFocus } from "@/components/ventory/Advisor";
import { TrayImport, type TrayPayload } from "@/components/ventory/TrayImport";
import { commas } from "@/lib/ventory/export/model";
import { AgeColumns, Bars, Count, Delta, Gauge, Histogram, Kicker, PairBars, Segmented, Spark, Split, Trend } from "@/components/ventory/charts";
import { ExportCenter } from "@/components/ventory/ExportCenter";
import { ageTone, cash, compare, halfSize, marginOf, measure, pct, series, sizeName, TONES } from "@/lib/ventory/metrics";
import { convertToUs } from "@/lib/ventory/sizes";
import { APP_VERSION } from "@/spa/config";
import { addSamples, applyTrayImport, CHECKPOINT_CAP, clearSelected, createCheckpoint, deleteAd, deletePiece, importPieces, isLegacySample, isSampleId, loadFloor, removeSamples, replaceFloor, restoreCheckpoint, sampleSetSize, saveAd, saveAds, saveLang, saveMark, savePiece, saveTheme, syncStatus } from "@/lib/ventory/server";
import { mirrorLang, tx, type Lang, type StrKey } from "@/lib/ventory/i18n";
import { asTheme, isLightTheme, LIGHT_THEMES, THEMES, type ThemeId } from "@/lib/ventory/themes";
import { tone as litTone, toneInk } from "@/lib/ventory/tones";
import { syncBarsNow } from "@/spa/native";
import { Wordmark } from "./mark";
import { useScrollBars } from "./use-scroll-bars";
import { RippleButton, rippleNav } from "./ripple";

const SETTING_FOLDS = ["theme", "lang", "ads", "backup", "sample", "security", "remove"] as const;
type Floor = Awaited<ReturnType<typeof loadFloor>>;
type View = "floor" | "history" | "ledger";
type Shelf = "live" | "all" | Status;
type Desk = "stats" | "advisor";
type Lens = "hand" | "incoming" | "revenue" | "profit";
type Layout = "card" | "medium" | "list" | "g2" | "g3" | "g4";
type Face = "large" | "medium" | "list" | "grid";

/**
 * Render windowing (1.10.0, Prejudice cure Wave 6): a long list mounts only its
 * first chunk of cards; a sentinel near the end of the mounted band grows the
 * window a chunk at a time as it approaches the viewport. The fold structure,
 * the cascade and every theme are untouched — what changes is only HOW MANY
 * cards exist in the tree at once. At 900 pieces the un-windowed floor mounted
 * ~54k DOM nodes and a view switch cost ~3 s on the bench; the data was never
 * the problem, the mounted tree was. The window resets when the list's own
 * identity changes (search, filters, History tab) — never on a view switch,
 * so moving between views re-mounts nothing.
 */
const WINDOW_CHUNK = 32;
function useWindowed(resetKey: string, total: number) {
  const [count, setCount] = useState(WINDOW_CHUNK);
  useEffect(() => {
    setCount(WINDOW_CHUNK);
  }, [resetKey]);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  // Growth is SCROLL-GATED: the window widens only when the page has actually
  // scrolled since the last growth. Without the gate, a short page (folds still
  // closed) keeps the sentinel near the viewport and the observer cascades the
  // window open on its own — the bench caught it at 280 mounted cards with
  // nobody scrolling. Scrolling is the only honest signal that more is needed.
  const lastScrollY = useRef<number | null>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || count >= total) return;
    if (lastScrollY.current == null) lastScrollY.current = window.scrollY;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        const y = window.scrollY;
        if (lastScrollY.current != null && Math.abs(y - lastScrollY.current) < 60) return;
        lastScrollY.current = y;
        setCount((current) => Math.min(total, current + WINDOW_CHUNK));
      },
      { rootMargin: "900px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [count, total]);
  return { count, sentinelRef, hasMore: count < total };
}

function applyTheme(theme: ThemeId) {
  const root = document.documentElement;
  // Tron carries its own type (Faro's provider pattern): Orbitron for the
  // display face, Exo 2 for text, loaded only when Tron is first chosen —
  // the styles.css tron block points the font variables at them.
  if (theme === "tron" && !document.getElementById("tron-fonts")) {
    const link = document.createElement("link");
    link.id = "tron-fonts";
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Orbitron:wght@500;700&family=Exo+2:wght@400;500;600;700&display=swap";
    document.head.appendChild(link);
  }
  // 1.0.4: nothing to arm or time here — styles.css carries no color
  // transition anymore, so setting data-theme swaps the palette in one frame.
  // (1.0.3 parked a .theming class for 240ms to run a blanket 180ms fade;
  // that fade WAS the lag the flip was reported for.)
  root.dataset.theme = theme;
  const color = THEMES.find((item) => item.id === theme)?.color;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", color ?? "#121410");
  // 1.0.5: tell the Android shell NOW, in this same task — data-theme is set and
  // the meta already carries the new colour, so the sampled bar colours are the
  // new theme's. Waiting for the debounced observer (the pre-1.0.5 path) left
  // the status strip and the bottom background in the old theme ~160ms after
  // the content had already flipped. A no-op outside the shell.
  syncBarsNow();
  try {
    localStorage.setItem("ventory-theme", theme);
  } catch {
    /* ignore */
  }
}

function typeIcon(piece: Piece) {
  const text = `${piece.category} ${piece.subcategory} ${piece.name}`;
  if (/glass|sunglass|gafa|lente/i.test(text)) return Glasses;
  if (/watch|reloj/i.test(text)) return Watch;
  if (/bag|bolso|purse|cartera/i.test(text)) return ShoppingBag;
  if (/jacket|coat|chaqueta|blazer/i.test(text)) return Shirt;
  if (/boot|shoe|chelsea|zapato|bota|sneaker/i.test(text)) return Footprints;
  return Package;
}

function styleOf(piece: Piece) {
  const set = piece.subcategory.trim();
  if (set) return set;
  const category = piece.category.trim();
  const name = piece.name.trim();
  if (!category || !name) return "";
  const stripped = name.replace(new RegExp(`\\b${category.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"), " ").replace(/\s+/g, " ").trim();
  if (!stripped || stripped.toLowerCase() === name.toLowerCase()) return "";
  return stripped;
}

function isSale(piece: Piece) {
  return piece.status === "sold" || piece.wasSold;
}

type SaleLine = { name: string; count: number; revenue: number; profit: number; unpriced: number; costedRevenue?: number; costedProfit?: number };

function salesOf(pieces: Piece[], lang: Lang = "en"): SaleLine[] {
  const map = new Map<string, SaleLine>();
  for (const piece of pieces) {
    const name = piece.name.trim() || tx(lang, "common.untitled");
    const row = map.get(name) ?? { name, count: 0, revenue: 0, profit: 0, unpriced: 0 };
    row.count += piece.qty;
    if (piece.saleCents == null) row.unpriced += piece.qty;
    else {
      const moneyIn = profitOf(piece);
      if (moneyIn) {
        row.revenue += moneyIn.revenue;
        row.profit += moneyIn.profit;
        if (piece.costCents > 0) {
          row.costedRevenue = (row.costedRevenue ?? 0) + moneyIn.revenue;
          row.costedProfit = (row.costedProfit ?? 0) + moneyIn.profit;
        }
      }
    }
    map.set(name, row);
  }
  return [...map.values()].sort((a, b) => b.revenue - a.revenue || b.count - a.count);
}

function take(piece: Piece) {
  const moneyIn = profitOf(piece);
  return moneyIn ? { revenue: moneyIn.revenue, profit: moneyIn.profit } : null;
}

type Grain = "week" | "month" | "year";

function periodsOf(pieces: Piece[], grain: Grain, lang: Lang = "en") {
  const buckets = new Map<string, { label: string; stamp: number; revenue: number; profit: number; count: number }>();
  for (const piece of pieces.filter(isSale)) {
    const moneyIn = take(piece);
    const when = piece.soldOn;
    let label = tx(lang, "stats.noDate");
    let stamp = 0;
    if (when) {
      const [year, month, day] = when.split("-").map(Number);
      const date = new Date(year, (month || 1) - 1, day || 1);
      if (grain === "year") {
        label = String(year);
        stamp = new Date(year, 0, 1).getTime();
      } else if (grain === "month") {
        label = date.toLocaleDateString(lang === "es" ? "es" : "en-US", { month: "short", year: "numeric" });
        stamp = new Date(year, (month || 1) - 1, 1).getTime();
      } else {
        const start = new Date(date);
        start.setDate(date.getDate() - ((date.getDay() + 6) % 7));
        label = start.toLocaleDateString(lang === "es" ? "es" : "en-US", { month: "short", day: "numeric" });
        stamp = start.getTime();
      }
    }
    const row = buckets.get(label) ?? { label, stamp, revenue: 0, profit: 0, count: 0 };
    row.count += piece.qty;
    if (moneyIn) {
      row.revenue += moneyIn.revenue;
      row.profit += moneyIn.profit;
    }
    buckets.set(label, row);
  }
  return [...buckets.values()].sort((a, b) => a.stamp - b.stamp).slice(-8);
}

type Note = { title: string; body: string };

function advise(pieces: Piece[], ads: Ad[]): Note[] {
  if (!pieces.length) return [{ title: "Start", body: "The floor is empty. Add a piece, or load a sample, and this will start reading the pattern." }];
  const notes: Note[] = [];
  const sold = pieces.filter(isSale);
  const held = pieces.filter((piece) => piece.status === "available" || piece.status === "incoming");
  const months = periodsOf(pieces, "month").filter((row) => row.revenue > 0);
  const recent = months.at(-1);
  const before = months.at(-2);
  if (recent && before) {
    const change = before.profit === 0 ? null : Math.round(((recent.profit - before.profit) / Math.abs(before.profit)) * 100);
    notes.push({
      title: change == null ? "This month" : change >= 0 ? "Moving ahead" : "Slower than last month",
      body: change == null
        ? `${recent.label} left ${money(recent.profit)}. ${before.label} had not left anything yet.`
        : change >= 0
          ? `${recent.label} left ${money(recent.profit)} after cost, ${change}% more than ${before.label}.`
          : `${recent.label} left ${money(recent.profit)} after cost, ${Math.abs(change)}% less than ${before.label}.`,
    });
  } else if (recent) {
    notes.push({
      title: "Where you are",
      body: `${recent.label} is the only month with sales so far: ${money(recent.revenue)} in, ${money(recent.profit)} left, on ${recent.count} ${recent.count === 1 ? "sale" : "sales"}.`,
    });
  }

  const tracked = sold.reduce((sum, piece) => sum + piece.qty, 0) + held.reduce((sum, piece) => sum + piece.qty, 0);
  const soldQty = sold.reduce((sum, piece) => sum + piece.qty, 0);
  if (tracked) {
    const rate = Math.round((soldQty / tracked) * 100);
    notes.push({ title: "How much has left", body: `${soldQty} of ${tracked} pieces have sold. That is ${rate}% of what you have tracked.` });
  }

  const best = salesOf(sold)[0];
  if (best && best.revenue > 0) {
    notes.push({ title: "What pays", body: `${best.name} has brought in the most: ${best.count} sold, ${money(best.revenue)} in, ${money(best.profit)} left.` });
  }

  const priced = sold.filter((piece) => piece.saleCents != null);
  const revenue = priced.reduce((sum, piece) => sum + (piece.saleCents ?? 0) * piece.qty, 0);
  const cost = priced.reduce((sum, piece) => sum + effectiveCostCents(piece) * piece.qty, 0);
  if (revenue > 0) {
    const margin = Math.round(((revenue - cost) / revenue) * 100);
    notes.push({
      title: margin < 30 ? "The gap is thin" : "The gap is healthy",
      body: margin < 30
        ? `You keep ${margin} cents of each dollar. Buy lower, or ask more, before the next restock.`
        : `You keep ${margin} cents of each dollar. Protect that when you offer a discount.`,
    });
  }

  const soldSizes = new Map<string, number>();
  for (const piece of sold) {
    const size = piece.usSize || piece.sizeLabel;
    if (size) soldSizes.set(size, (soldSizes.get(size) ?? 0) + piece.qty);
  }
  const stockSizes = new Set(held.map((piece) => piece.usSize || piece.sizeLabel).filter(Boolean));
  const missing = [...soldSizes.entries()].sort((a, b) => b[1] - a[1]).find(([size]) => !stockSizes.has(size));
  const topSize = [...soldSizes.entries()].sort((a, b) => b[1] - a[1])[0];
  if (missing) notes.push({ title: "Buy this size again", body: `Size ${missing[0]} has sold ${missing[1]} ${missing[1] === 1 ? "time" : "times"} and none are on the floor now.` });
  else if (topSize) notes.push({ title: "The size that leaves", body: `Size ${topSize[0]} is the one that sells most. Keep at least one on hand.` });

  const holds = sold.map((piece) => daysHeld(piece.receivedOn, piece.soldOn)).filter((days): days is number => days != null);
  const sitting = held
    .map((piece) => ({ piece, days: daysHeld(piece.receivedOn, null) }))
    .filter((row): row is { piece: Piece; days: number } => row.days != null);
  if (holds.length && sitting.length) {
    const average = Math.round(holds.reduce((sum, days) => sum + days, 0) / holds.length);
    const oldest = [...sitting].sort((a, b) => b.days - a.days)[0];
    if (oldest && oldest.days > average + 14) {
      notes.push({ title: "Waiting too long", body: `Sold pieces left in about ${average} days. ${oldest.piece.name} has been here ${oldest.days}. Relist it or lower the ask.` });
    }
  }

  const tied = held.reduce((sum, piece) => sum + piece.costCents * piece.qty, 0);
  const profit = revenue - cost;
  if (tied > 0 && sold.length) {
    notes.push({
      title: "Money still sitting",
      body: tied > Math.max(0, profit)
        ? `The floor is holding ${money(tied)}. That is more than the ${money(profit)} you have kept so far. Sell before you buy more.`
        : `The floor is holding ${money(tied)}. You have already kept ${money(profit)}, so the stock is not ahead of you.`,
    });
  }

  const discount = sold.reduce((sum, piece) => sum + priceCutCents(piece) * piece.qty, 0);
  if (discount > 0) notes.push({ title: "Given away", body: `Discounts have taken ${money(discount)} off the sales you recorded.` });

  const unpriced = sold.length - priced.length;
  if (unpriced) notes.push({ title: "Missing prices", body: `${unpriced} sold ${unpriced === 1 ? "piece has" : "pieces have"} no final price, so the profit is still short.` });
  if (!sold.length) notes.push({ title: "No sales yet", body: "Nothing has sold yet. The available shelf is where the next sale has to come from." });

  const inCar = held.filter((piece) => piece.place === "car").reduce((sum, piece) => sum + piece.qty, 0);
  if (inCar) notes.push({ title: "In the car", body: `${inCar} ${inCar === 1 ? "piece is" : "pieces are"} in the car. They sell faster once they are listed from home.` });
  const problems = pieces.filter((piece) => piece.problem).length;
  if (problems) notes.push({ title: "Open problems", body: `${problems} ${problems === 1 ? "piece is" : "pieces are"} flagged. Settle those before buying the same thing again.` });

  if (ads.length) {
    const spent = ads.reduce((sum, ad) => sum + ad.spentCents, 0);
    const worked = ads.filter((ad) => ad.worked === "yes").length;
    notes.push({
      title: "Promotion",
      body: worked
        ? `${worked} of ${ads.length} ads worked, on ${money(spent)} spent. Put the next dollar on the product that already sold.`
        : `Ads have cost ${money(spent)} and none are marked as having worked. Pause them before you pay again.`,
    });
  }

  return notes;
}

export function House() {
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [theme, setTheme] = useState<ThemeId>("night");
  const [checks, setChecks] = useState<Floor["checkpoints"]>([]);
  const [marks, setMarks] = useState<Floor["marks"]>([]);
  const [ads, setAds] = useState<Floor["ads"]>([]);
  const [adsOn, setAdsOn] = useState(true);
  const [lang, setLang] = useState<Lang>("en");
  // t reads the language through a ref, so the stable useCallback handlers
  // (frozen at first render by design) still speak the CURRENT language.
  const langRef = useRef(lang);
  langRef.current = lang;
  const t = (key: StrKey, vars?: Record<string, string | number>) => tx(langRef.current, key, vars);
  const [openStats, setOpenStats] = useState<string[]>([]);
  const [pinnedStats, setPinnedStats] = useState<string[]>([]);
  const [statsReady, setStatsReady] = useState(false);
  const [view, setView] = useState<View>("floor");
  const [desk, setDesk] = useState<Desk>("stats");
  const [exporting, setExporting] = useState(false);
  const [chip, setChip] = useState<Shelf>("live");
  const [lens, setLens] = useState<Lens | null>(null);
  const [past, setPast] = useState<"sold" | "archived">("sold");
  const [face, setFace] = useState<Face>("large");
  const [cols, setCols] = useState<2 | 3 | 4>(2);
  const layout: Layout = face === "large" ? "card" : face === "medium" ? "medium" : face === "list" ? "list" : cols === 2 ? "g2" : cols === 3 ? "g3" : "g4";
  const listClass = layout === "card" ? "mt-4 space-y-3" : layout === "g2" ? "mt-4 grid grid-cols-2 gap-2" : layout === "g3" ? "mt-4 grid grid-cols-3 gap-2" : layout === "g4" ? "mt-4 grid grid-cols-4 gap-1.5" : "mt-4 space-y-2";
  const nestClass = listClass.replace("mt-4 ", "");
  // Tablet landscape (1.1.4): in a grid layout the group's cards run in ONE continuous grid across
  // its subcategories — the sub wrappers and their lists flatten (lg:contents) so the subcategory
  // header becomes a tile in the same flow and no card is left alone on a half-empty row. Below lg
  // (and in the card/list layouts) the rendering is exactly what it has always been.
  const wideCols = layout === "g2" ? "lg:grid-cols-2" : layout === "g3" ? "lg:grid-cols-3" : layout === "g4" ? "lg:grid-cols-4" : "";
  const wideGrid = wideCols !== "";
  const [filterOpen, setFilterOpen] = useState(false);
  const [kind, setKind] = useState("all");
  const [product, setProduct] = useState("all");
  const [openCats, setOpenCats] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<PieceInput | null>(null);
  const [editorFocus, setEditorFocus] = useState<AdviceFocus | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ piece: Piece; status?: Status; problem?: string; title: string; detail: string } | null>(null);
  const [undo, setUndo] = useState<{ previous: Piece; name: string; what: string } | null>(null);
  const [undoOpen, setUndoOpen] = useState(false);
  const [settings, setSettings] = useState(false);
  const [openSettings, setOpenSettings] = useState<string[]>([]);
  const [wipe, setWipe] = useState<string[]>([]);
  const [wipeAsk, setWipeAsk] = useState(false);
  const [sampleAsk, setSampleAsk] = useState(false);
  const [checkAsk, setCheckAsk] = useState<{ id: string; label: string } | null>(null);
  const [wiping, setWiping] = useState(false);
  const [notice, setNotice] = useState("");
  // A notice reports a moment, not a state: it clears itself (button audit V-9).
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 9000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const touchX = useRef(0);
  const topRef = useRef<HTMLElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  const [bars, setBars] = useState<{ top: HTMLElement | null; dock: HTMLElement | null }>({ top: null, dock: null });

  useEffect(() => {
    if (!undo || undoOpen) return;
    if (undo.what !== "Sold" && undo.what !== "Delete" && undo.what !== "Remove") {
      setUndo(null);
      return;
    }
    const timer = window.setTimeout(() => setUndo(null), 6000);
    return () => window.clearTimeout(timer);
  }, [undo, undoOpen]);

  useLayoutEffect(() => {
    const reset = () => {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };
    reset();
    const frame = requestAnimationFrame(reset);
    return () => cancelAnimationFrame(frame);
  }, [view]);

  useEffect(() => {
    let cancel = false;
    loadFloor()
      .then((data) => {
        if (cancel) return;
        setPieces(data.pieces);
        setMarks(data.marks);
        setAds(data.ads);
        setAdsOn(data.adsOn);
        setLang(data.lang);
        mirrorLang(data.lang);
        setTheme(asTheme(data.theme));
        setChecks(data.checkpoints);
        applyTheme(asTheme(data.theme));
        setPhase("ready");
      })
      .catch((err: unknown) => {
        if (cancel) return;
        setError(err instanceof Error ? err.message : "Could not open the floor");
        setPhase("error");
      });
    return () => {
      cancel = true;
    };
  }, []);

  // Static app (src/spa): another device's changes arrive by sync; take them in without closing what is open.
  useEffect(() => {
    const refresh = () => {
      void loadFloor().then((data) => {
        setPieces(data.pieces);
        setMarks(data.marks);
        setAds(data.ads);
        setAdsOn(data.adsOn);
        setLang(data.lang);
        mirrorLang(data.lang);
        setChecks(data.checkpoints);
        const next = asTheme(data.theme);
        setTheme(next);
        applyTheme(next);
      });
    };
    window.addEventListener("ventory-remote", refresh);
    return () => window.removeEventListener("ventory-remote", refresh);
  }, []);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pieces.filter((piece) => {
      if (lens === "hand" && piece.status !== "available") return false;
      if (lens === "incoming" && piece.status !== "incoming") return false;
      if (!lens && chip === "live" && piece.status !== "available" && piece.status !== "incoming") return false;
      if (!lens && chip !== "live" && chip !== "all" && piece.status !== chip) return false;
      if (kind !== "all" && piece.category.trim().toLowerCase() !== kind) return false;
      if (!q) return true;
      return `${piece.name} ${piece.brand} ${piece.category} ${piece.subcategory} ${piece.source} ${piece.clientName}`.toLowerCase().includes(q);
    });
  }, [pieces, chip, query, lens, kind]);

  const groups = useMemo(() => {
    const cats = new Map<string, Map<string, Piece[]>>();
    for (const piece of visible) {
      const category = piece.category.trim() || t("common.unsorted");
      const sub = styleOf(piece);
      const bucket = cats.get(category) ?? new Map<string, Piece[]>();
      const list = bucket.get(sub) ?? [];
      list.push(piece);
      bucket.set(sub, list);
      cats.set(category, bucket);
    }
    return [...cats.entries()]
      .sort((a, b) => (a[0] === t("common.unsorted") ? 1 : b[0] === t("common.unsorted") ? -1 : a[0].localeCompare(b[0])))
      .map(([category, subs]) => ({
        category,
        count: [...subs.values()].reduce((sum, list) => sum + list.length, 0),
        subs: [...subs.entries()]
          .sort((a, b) => (a[0] === "" ? 1 : b[0] === "" ? -1 : a[0].localeCompare(b[0])))
          .map(([name, items]) => ({ name, items })),
      }));
  }, [visible, lang]);

  const history = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pieces
      .filter((piece) => piece.status === past)
      .filter((piece) => (past === "sold" ? product === "all" || piece.name.trim().toLowerCase() === product : kind === "all" || piece.category.trim().toLowerCase() === kind))
      .filter((piece) => !q || `${piece.name} ${piece.brand} ${piece.category} ${piece.source} ${piece.clientName}`.toLowerCase().includes(q))
      .sort((a, b) => (b.soldOn || b.receivedOn || "").localeCompare(a.soldOn || a.receivedOn || ""));
  }, [pieces, past, query, kind, product]);

  // 1.10.0: the two windowed lists. The floor window counts cards in render
  // order across the open folds; History is a flat slice.
  const floorWindow = useWindowed(`floor|${query}|${kind}|${chip}|${lens ?? ""}`, visible.length);
  const historyWindow = useWindowed(`history|${past}|${product}|${kind}|${query}|${layout}`, history.length);

  // 1.10.0: stable card handlers (see PieceCard) — one identity for the whole
  // session, so memoized cards never re-render on unrelated state changes.
  // requestStatus/requestProblem read only their arguments and setState.
  const openPieceCard = useCallback((piece: Piece) => {
    setEditorFocus(null);
    setEditor({ ...piece });
  }, []);
  const statusPieceCard = useCallback((piece: Piece, status: Status) => requestStatus(piece, status), []);
  const deletePieceCard = useCallback((piece: Piece) => setConfirmId(piece.id), []);
  const problemPieceCard = useCallback((piece: Piece, problem: string) => requestProblem(piece, problem), []);

  const kinds = useMemo(() => {
    const seen = new Map<string, string>();
    for (const piece of pieces) {
      const label = piece.category.trim();
      if (!label) continue;
      const id = label.toLowerCase();
      if (!seen.has(id)) seen.set(id, label);
    }
    return [...seen.entries()].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [pieces]);

  const products = useMemo(() => {
    const seen = new Map<string, string>();
    for (const piece of pieces) {
      const label = piece.name.trim();
      if (!label) continue;
      const id = label.toLowerCase();
      if (!seen.has(id)) seen.set(id, label);
    }
    return [...seen.entries()].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [pieces]);

  const soldLines = useMemo(() => salesOf(pieces.filter((piece) => piece.status === "sold"), lang), [pieces, lang]);
  const countedLines = useMemo(() => salesOf(pieces.filter(isSale), lang), [pieces, lang]);

  const stats = useMemo(() => {
    const available = pieces.filter((piece) => piece.status === "available").reduce((sum, piece) => sum + piece.qty, 0);
    const incoming = pieces.filter((piece) => piece.status === "incoming").reduce((sum, piece) => sum + piece.qty, 0);
    const sold = pieces.filter(isSale);
    const priced = sold.filter((piece) => piece.saleCents != null);
    const revenue = priced.reduce((sum, piece) => sum + (piece.saleCents ?? 0) * piece.qty, 0);
    const cost = priced.reduce((sum, piece) => sum + effectiveCostCents(piece) * piece.qty, 0);
    const tied = pieces.filter((piece) => piece.status === "available" || piece.status === "incoming").reduce((sum, piece) => sum + piece.costCents * piece.qty, 0);
    return { available, incoming, sold: sold.reduce((sum, piece) => sum + piece.qty, 0), revenue, profit: revenue - cost, tied, unpriced: sold.length - priced.length, cost };
  }, [pieces]);

  const picture = useMemo(() => {
    const held = pieces.filter((piece) => piece.status === "available" || piece.status === "incoming");
    const sold = pieces.filter(isSale);
    const sizeOf = (piece: Piece) => (piece.usSize ? `US ${halfSize(piece.usSize)}` : piece.sizeLabel ? `${piece.sizeSystem} ${piece.sizeLabel}` : tx(lang, "stats.noSize"));
    const holds = sold.map((piece) => daysHeld(piece.receivedOn, piece.soldOn)).filter((days): days is number => days != null);
    const sitting = held.map((piece) => daysHeld(piece.receivedOn, null)).filter((days): days is number => days != null);
    return {
      home: held.filter((piece) => piece.place === "home").reduce((sum, piece) => sum + piece.qty, 0),
      car: held.filter((piece) => piece.place === "car").reduce((sum, piece) => sum + piece.qty, 0),
      loose: held.filter((piece) => !piece.place).reduce((sum, piece) => sum + piece.qty, 0),
      sizesHere: barsOf(held, sizeOf, lang),
      sizesSold: barsOf(sold, sizeOf, lang),
      sources: barsOf(pieces.filter((piece) => piece.source), (piece) => piece.source, lang),
      soldNow: pieces.filter((piece) => piece.status === "sold").reduce((sum, piece) => sum + piece.qty, 0),
      archived: pieces.filter((piece) => piece.status === "archived").reduce((sum, piece) => sum + piece.qty, 0),
      avgHold: holds.length ? Math.round(holds.reduce((sum, days) => sum + days, 0) / holds.length) : null,
      oldest: sitting.length ? Math.max(...sitting) : null,
      problems: pieces.filter((piece) => piece.problem).length,
      margin: (() => { const share = marginOf(pieces.filter((piece) => piece.status === "sold" || piece.wasSold)); return share == null ? null : Math.round(share * 100); })(),
    };
  }, [pieces, stats.profit, stats.revenue, lang]);

  // 1.10.0: memoized — the floor panel's content is memoized as a whole, and a
  // fresh object identity here every render would defeat it.
  const month = useMemo(() => periodsOf(pieces, "month", lang).filter((row) => row.stamp > 0).at(-1) ?? null, [pieces, lang]);
  const datedMonths = periodsOf(pieces, "month").filter((row) => row.stamp > 0);
  const datedWeeks = periodsOf(pieces, "week").filter((row) => row.stamp > 0);
  const pricedQty = pieces.filter((piece) => isSale(piece) && piece.saleCents != null).reduce((sum, piece) => sum + piece.qty, 0);
  const givenAway = pieces.filter(isSale).reduce((sum, piece) => sum + priceCutCents(piece) * piece.qty, 0);
  const sitting = useCallback((status: "available" | "incoming") => pieces.filter((piece) => piece.status === status).reduce((sum, piece) => sum + piece.costCents * piece.qty, 0), [pieces]);

  useEffect(() => {
    setOpenStats(readStatList("ventory-stat-open"));
    setPinnedStats(readStatList("ventory-stat-pin"));
    setStatsReady(true);
  }, []);
  useEffect(() => {
    if (!statsReady) return;
    localStorage.setItem("ventory-stat-open", JSON.stringify(openStats));
    localStorage.setItem("ventory-stat-pin", JSON.stringify(pinnedStats));
  }, [openStats, pinnedStats, statsReady]);

  const brief = useMemo(() => buildAdvice(pieces, adsOn ? ads : [], lang), [pieces, ads, adsOn, lang]);

  // The visible state the Advisor's logic engine reads (1.16.0): theme,
  // language, the ads switch, the version, whether the sample floor is
  // present, the checkpoints and the live sync reading — all from the
  // house's real state, rebuilt whenever any of it moves.
  const logicState = useMemo(() => ({
    theme,
    themeLight: isLightTheme(theme),
    lang,
    adsOn,
    version: APP_VERSION,
    samplePresent: pieces.some((piece) => isSampleId(piece.id)) || ads.some((ad) => isSampleId(ad.id)),
    checkpoints: checks.map((check) => ({ label: check.label, createdAt: check.createdAt, count: check.count })),
    checkpointCap: CHECKPOINT_CAP,
    sync: syncStatus(),
  }), [theme, lang, adsOn, pieces, ads, checks]);

  const savingRef = useRef(false);
  async function onSave(input: PieceInput) {
    // 1.8.0: one tap, one piece — a second Save while the first is still writing
    // used to mint a second copy of a new piece (both calls carried no id yet).
    if (savingRef.current) return;
    savingRef.current = true;
    try {
    const saved = await savePiece({ data: input });
    if (!saved) return;
    setPieces((current) => {
      const next = current.filter((piece) => piece.id !== saved.id);
      return [...next, saved].sort((a, b) => a.sort - b.sort);
    });
    setEditor(null);
    setEditorFocus(null);
    if (saved.status === "sold" || saved.status === "archived") {
      setPast(saved.status);
      setView("history");
      return;
    }
    if (saved.status === "kept") return;
    setView("floor");
    setChip(saved.status === "available" || saved.status === "incoming" ? "live" : saved.status);
    } finally {
      savingRef.current = false;
    }
  }

  function requestStatus(piece: Piece, status: Status) {
    const next: Status = status === "incoming" && piece.status === "incoming" ? "available" : status;
    if (piece.status === next) return;
    const unselectComing = piece.status === "incoming" && next === "available";
    const word = next === "incoming" ? t("ask.wordComing") : next === "sold" ? t("status.sold") : next === "available" ? t("status.available") : t("status.archived");
    const detail =
      next === "sold"
        ? t("ask.soldDetail", { price: money(piece.saleCents ?? piece.askCents), channel: piece.channel || "Facebook Marketplace" })
        : unselectComing
          ? t("ask.offComingDetail")
          : next === "incoming"
            ? t("ask.comingDetail")
            : next === "archived"
              ? t("ask.archiveDetail")
              : t("ask.backDetail");
    setAsk({
      piece,
      status: next,
      title: unselectComing ? t("ask.takeOffComing", { name: piece.name }) : t("ask.markAs", { name: piece.name, word }),
      detail,
    });
  }

  function requestProblem(piece: Piece, problem: string) {
    const label = problem ? t(`problem.${problem}` as StrKey) : t("problem.clear");
    setAsk({
      piece,
      problem,
      title: problem ? t("ask.problemTitle", { label, name: piece.name }) : t("ask.clearProblemTitle", { name: piece.name }),
      detail: t("ask.nothingDetail"),
    });
  }

  function commitAsk() {
    if (!ask) return;
    const previous = ask.piece;
    const status = ask.status;
    const next: Piece = status
      ? {
          ...previous,
          status,
          saleCents: status === "sold" ? (previous.saleCents ?? previous.askCents) : status === "archived" ? previous.saleCents : null,
          soldOn: status === "sold" ? previous.soldOn || todayISO() : status === "archived" ? previous.soldOn : null,
          wasSold: status === "sold" ? true : status === "archived" ? previous.wasSold || previous.status === "sold" : previous.wasSold,
          channel: status === "sold" && !previous.channel ? "Facebook Marketplace" : previous.channel,
        }
      : { ...previous, problem: ask.problem ?? "" };
    setAsk(null);
    void savePiece({ data: next }).then((saved) => {
      if (!saved) return;
      setPieces((current) => current.map((item) => (item.id === saved.id ? saved : item)));
      if (status === "sold") {
        // 1.6.1: selling a sample piece adopts it (new id) — Undo must restore the
        // pre-sale fields onto the piece's CURRENT id, or it would resurrect the
        // retired sample id beside the adopted copy.
        const undoPiece: Piece = saved.id !== previous.id
          ? { ...saved, status: previous.status, saleCents: previous.saleCents, soldOn: previous.soldOn, wasSold: previous.wasSold, channel: previous.channel }
          : previous;
        setUndo({ previous: undoPiece, name: previous.name, what: "Sold" });
        setUndoOpen(false);
      }
    });
  }

  function commitUndo() {
    if (!undo) return;
    const previous = undo.previous;
    const next: Piece =
      undo.what === "Sold"
        ? // 1.8.0: Reverse restores the status the piece actually had before the sale —
          // an incoming piece comes back Incoming. (Before, every reversed sale landed
          // Available, quietly promoting pieces that had never arrived.)
          { ...previous, status: previous.status, saleCents: null, soldOn: null, wasSold: false }
        : previous;
    void savePiece({ data: next }).then((saved) => {
      if (!saved) return;
      setPieces((current) => {
        const exists = current.some((item) => item.id === saved.id);
        const next = exists ? current.map((item) => (item.id === saved.id ? saved : item)) : [...current, saved];
        return next.sort((a, b) => a.sort - b.sort);
      });
      setUndo(null);
      setUndoOpen(false);
    });
  }

  // Faro's quick day/night flip: one tap steps to the other side, back to the
  // theme you last used on that side (remembered per side), not a fixed default.
  function flipTheme() {
    const dark = !isLightTheme(theme);
    let stored: string | null = null;
    try {
      localStorage.setItem(dark ? "ventory-night-theme" : "ventory-day-theme", theme);
      stored = localStorage.getItem(dark ? "ventory-day-theme" : "ventory-night-theme");
    } catch {
      /* ignore */
    }
    const pool: ThemeId[] = dark ? LIGHT_THEMES : THEMES.map((item) => item.id).filter((id) => !isLightTheme(id));
    const next: ThemeId = stored && pool.includes(stored as ThemeId) ? (stored as ThemeId) : dark ? "day" : "night";
    setTheme(next);
    applyTheme(next);
    void saveTheme({ data: next });
  }

  // 1.10.0: stable identities so the memoized ledger panel is not defeated.
  const foldStat = useCallback((id: string) => {
    if (pinnedStats.includes(id)) return;
    setOpenStats((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }, [pinnedStats]);
  const pinStat = useCallback((id: string) => {
    setPinnedStats((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
    setOpenStats((current) => (current.includes(id) ? current : [...current, id]));
  }, []);
  // The Bridge (1.14.0): an Advisor answer leads to its exact Statistics
  // fold — desk switched, fold opened (never toggled shut), then scrolled
  // into view once the desk has rendered.
  const showStat = useCallback((id: string) => {
    setDesk("stats");
    setOpenStats((current) => (current.includes(id) ? current : [...current, id]));
    window.setTimeout(() => {
      document.querySelector(`[data-shot="stat-${id}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
    }, 400);
  }, []);

  const panel = (id: View) =>
    view === id
      ? "surface relative translate-y-0 opacity-100 blur-none"
      : "surface pointer-events-none absolute inset-x-0 top-0 h-0 overflow-hidden opacity-0";

  const samplePieces = pieces.filter((piece) => piece.id.startsWith("sample-"));
  const sampleAds = ads.filter((ad) => ad.id.startsWith("sample-"));
  const legacyPieces = pieces.filter((piece) => isLegacySample(piece));
  const sampleSet = sampleSetSize();
  const sampleComplete = samplePieces.length >= sampleSet.pieces && sampleAds.length >= sampleSet.ads && legacyPieces.length === 0;
  const sampleOn = samplePieces.length > 0 || sampleAds.length > 0 || legacyPieces.length > 0;

  const loadSampleFloor = useCallback(() => {
    void addSamples()
      .then((next) => {
        setPieces(next.pieces);
        setAds(next.ads);
        setSettings(false);
        setView("floor");
        setNotice(t("sample.added"));
      })
      .catch((err: unknown) => setNotice(err instanceof Error ? err.message : t("sample.couldNotLoad")));
  }, []);

  const wipeRows = [
    { id: "available", label: t("status.available"), count: pieces.filter((piece) => piece.status === "available").length },
    { id: "incoming", label: t("status.incoming"), count: pieces.filter((piece) => piece.status === "incoming").length },
    { id: "sold", label: t("status.sold"), count: pieces.filter((piece) => piece.status === "sold").length },
    { id: "archived", label: t("status.archiveNoun"), count: pieces.filter((piece) => piece.status === "archived").length },
    { id: "kept", label: t("status.kept"), count: pieces.filter((piece) => piece.status === "kept").length },
    { id: "ads", label: t("remove.adRecords"), count: ads.length },
    { id: "backups", label: t("remove.savedBackups"), count: checks.length },
  ];
  const wipePicked = wipeRows.filter((row) => wipe.includes(row.id) && row.count > 0);

  function commitWipe() {
    if (!wipePicked.length || wiping) return;
    setWiping(true);
    const statuses = wipePicked.map((row) => row.id).filter((id) => id !== "ads" && id !== "backups");
    void clearSelected({ data: { statuses, ads: wipePicked.some((row) => row.id === "ads"), backups: wipePicked.some((row) => row.id === "backups") } })
      .then((next) => {
        setPieces(next.pieces);
        setAds(next.ads);
        setChecks(next.checkpoints);
        setEditor((current) => (current?.id && !next.pieces.some((piece) => piece.id === current.id) ? null : current));
        setAsk(null);
        setUndo(null);
        setUndoOpen(false);
        setWipe([]);
        setWipeAsk(false);
        const parts = [
          next.removedPieces ? `${next.removedPieces} ${next.removedPieces === 1 ? t("common.piece") : t("common.pieces")}` : "",
          next.removedAds ? `${next.removedAds} ${next.removedAds === 1 ? t("common.adRecord") : t("common.adRecords")}` : "",
          next.removedBackups ? `${next.removedBackups} ${next.removedBackups === 1 ? t("common.backupWord") : t("common.backupsWord")}` : "",
        ].filter(Boolean);
        setNotice(parts.length ? t("remove.noticeList", { parts: parts.join(", ") }) : t("remove.nothingMatched"));
      })
      .catch((err: unknown) => setNotice(err instanceof Error ? err.message : t("remove.couldNot")))
      .finally(() => setWiping(false));
  }

  useLayoutEffect(() => {
    setBars({ top: topRef.current, dock: dockRef.current });
  }, []);
  useScrollBars({
    scroller: typeof window === "undefined" ? null : window,
    header: bars.top,
    dock: bars.dock,
    pinned: Boolean(editor || settings || ask || undoOpen || wipeAsk || confirmId),
  });

  // 1.10.0: the three panels' contents are memoized as elements. A view
  // switch then changes only the sections' classes in the return below;
  // when a panel's own inputs have not changed, React reuses the element
  // and skips re-rendering that whole subtree. (The bench measured a
  // same-view re-render of the full tree at ~3.2 s on a 900-piece floor;
  // a switch now pays only the class flip.) Each deps list names every
  // reactive value its JSX reads; state setters are stable and the card
  // handlers are useCallback-stable, so they cannot go stale.
  const floorContent = useMemo(() => {
    let mounted = 0;
    return (
      <>
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t("floor.searchPlaceholder")}
        className="surface fold-row h-12 w-full rounded-2xl border border-line bg-panel px-4 text-sm outline-none focus:border-accent"
      />
      <div className="mt-3 grid grid-cols-2 gap-2">
        {([
          ["hand", t("floor.onHand"), String(stats.available), stats.available ? t("floor.ready", { amount: money(sitting("available")) }) : t("floor.nothingFloor"), Package, "#5f8f72"],
          ["incoming", t("status.incoming"), String(stats.incoming), stats.incoming ? t("floor.onTheWay", { amount: money(sitting("incoming")) }) : t("floor.nothingRoad"), Truck, "#5d86ad"],
          ["revenue", t("floor.revenue"), money(stats.revenue), month ? `${month.label} · ${money(month.revenue)}` : t("floor.nothingBooks"), CircleDollarSign, "#b08a3e"],
          ["profit", t("floor.profit"), money(stats.profit), picture.margin == null ? t("floor.noProfit") : t("floor.afterCost", { pct: picture.margin }), TrendingUp, "#8d6aad"],
        ] as const).map(([id, label, value, hint, icon, tone]) => (
          <Summary
            key={id}
            label={label}
            value={value}
            hint={hint}
            icon={icon}
            tone={tone}
            pressed={lens === id}
            dimmed={lens !== null && lens !== id}
            onClick={() => {
              setLens((current) => (current === id ? null : id));
              setView("floor");
            }}
          />
        ))}
      </div>
      <ViewBar lang={lang} face={face} cols={cols} onFace={setFace} onCols={setCols} kinds={kinds} kind={kind} open={filterOpen} onToggle={() => setFilterOpen((open) => !open)} onKind={(id) => { setKind(id); setFilterOpen(false); }} />
      {lens === "revenue" || lens === "profit" ? (
        <div className="mt-4 space-y-3">
          <Performance lang={lang} pieces={pieces} focus={lens} />
          <LatestSales lang={lang} pieces={pieces} onOpen={(piece) => { setEditorFocus(null); setEditor({ ...piece }); }} />
        </div>
      ) : (
        <>
      {notice ? <p className="mt-3 text-sm text-accent">{notice}</p> : null}
      {phase === "loading" ? <p className="mt-8 text-muted">{t("floor.opening")}</p> : null}
      {phase === "error" ? (
        <div className="mt-6 rounded-3xl border border-line bg-panel p-6">
          <p className="font-display text-2xl">{t("floor.didNotOpen")}</p>
          <p className="mt-2 text-sm text-muted">{error}</p>
        </div>
      ) : null}
      {phase === "ready" && visible.length === 0 ? (
        pieces.length > 0 && (query.trim().length > 0 || kind !== "all" || chip !== "live" || lens !== null) ? (
          // 1.8.0: a filtered-empty view says so — before, a search that matched
          // nothing declared "Nothing on this shelf" and offered to load the
          // sample floor onto a floor that was not empty at all (G-5).
          <div className="mt-6 rounded-3xl border border-line bg-panel px-6 py-8">
            <p className="font-display text-3xl">{query.trim() ? t("floor.noMatchQuery", { q: query.trim() }) : t("floor.noMatchFilters")}</p>
            <p className="mt-2 max-w-sm text-sm text-muted">{t("floor.notEmpty")}</p>
          </div>
        ) : (
          <div className="mt-6 rounded-3xl border border-line bg-panel px-6 py-8">
            <p className="font-display text-3xl">{t("floor.emptyTitle")}</p>
            <p className="mt-2 max-w-sm text-sm text-muted">{t("floor.emptyBody")}</p>
            <button
              type="button"
              className="press mt-5 h-11 rounded-full border border-line px-4 text-sm"
              onClick={loadSampleFloor}
            >
              {t("floor.loadSample")}
            </button>
          </div>
        )
      ) : null}
      <div className="mt-4 space-y-3">
        {groups.map((group) => {
          const open = query.trim().length > 0 || openCats.includes(group.category);
          return (
            <section key={group.category}>
              <button
                type="button"
                aria-expanded={open}
                className="press fold-row flex w-full items-center gap-3 rounded-2xl border border-line bg-panel px-4 py-3 text-left"
                onClick={() => setOpenCats((current) => (current.includes(group.category) ? current.filter((item) => item !== group.category) : [...current, group.category]))}
              >
                <span className="min-w-0 flex-1 truncate font-medium">{group.category}</span>
                <span className="rounded-full border border-line bg-panel-2 px-2 py-0.5 text-xs tabular-nums text-muted">{group.count}</span>
                <ChevronDown className={`size-4 text-muted transition-transform ${open ? "rotate-180" : ""}`} strokeWidth={1.75} />
              </button>
              {open ? (
                <div className={wideGrid ? `mt-3 space-y-4 lg:grid ${wideCols} ${layout === "g4" ? "lg:gap-1.5" : "lg:gap-2"} lg:space-y-0` : "mt-3 space-y-4"}>
                  {group.subs.map((sub) => {
                    // 1.10.0: a sub whose pieces all sit past the window does
                    // not mount at all — header included. On the 900-piece bench
                    // the ~510 sub headers alone were ~6,300 DOM nodes; the
                    // band now carries only what it shows.
                    const take = Math.max(0, Math.min(sub.items.length, floorWindow.count - mounted));
                    if (take === 0) return null;
                    mounted += take;
                    const photo = marks.find((mark) => mark.category.toLowerCase() === group.category.toLowerCase() && mark.subcategory.toLowerCase() === sub.name.toLowerCase())?.photo ?? "";
                    return (
                    <div key={sub.name || "plain"} className={wideGrid ? "lg:contents" : undefined}>
                      {sub.name ? (
                        <div className={`fold-row flex items-center gap-3 rounded-2xl border border-line bg-panel p-2 pr-4${wideGrid ? " lg:self-start" : ""}`}>
                          <label className="press relative grid size-16 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-xl bg-canvas text-muted">
                            {photo ? <img src={photo} alt="" className="size-full object-cover" /> : <ImagePlus className="size-5" strokeWidth={1.75} />}
                            <input
                              type="file"
                              accept="image/*"
                              className="sr-only"
                              onChange={(event) => {
                                const file = event.target.files?.[0];
                                event.target.value = "";
                                if (!file) return;
                                void compressPhoto(file).then((next) => {
                                  if (!next) return;
                                  void saveMark({ data: { category: group.category, subcategory: sub.name, photo: next } }).then(setMarks);
                                });
                              }}
                            />
                          </label>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{sub.name}</span>
                            <span className="block text-xs text-muted">{photo ? t("floor.inside", { n: sub.items.length }) : t("floor.addPhoto")}</span>
                          </span>
                        </div>
                      ) : null}
                      <ul className={`${nestClass} ${sub.name ? "mt-2" : ""}${wideGrid ? " lg:contents" : ""}`}>
                        {sub.items.slice(0, take).map((piece) => {
                          return (
                            <PieceCard
                              key={piece.id}
                              piece={piece}
                              layout={layout}
                              lang={lang}
                              iconic
                              onOpen={openPieceCard}
                              onStatus={statusPieceCard}
                              onDelete={deletePieceCard}
                              onProblem={problemPieceCard}
                            />
                          );
                        })}
                      </ul>
                    </div>
                    );
                  })}
                </div>
              ) : null}
            </section>
          );
        })}
      </div>
      {floorWindow.hasMore ? <div ref={floorWindow.sentinelRef} aria-hidden="true" className="h-1" /> : null}
        </>
      )}
      </>
    );
  }, [query, stats, sitting, month, picture, lens, face, cols, kinds, kind, filterOpen, pieces, notice, phase, error, visible, chip, groups, openCats, wideGrid, wideCols, layout, marks, nestClass, floorWindow.count, floorWindow.hasMore, loadSampleFloor, openPieceCard, statusPieceCard, deletePieceCard, problemPieceCard, lang]);

  const historyContent = useMemo(() => {
    return (
      <>
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t("floor.searchPlaceholder")}
        className="surface fold-row h-12 w-full rounded-2xl border border-line bg-panel px-4 text-sm outline-none focus:border-accent"
      />
      <div className="mt-3 grid grid-cols-2 gap-2">
        <HistoryChip
          label={t("status.sold")}
          value={String(pieces.filter((piece) => piece.status === "sold").reduce((sum, piece) => sum + piece.qty, 0))}
          hint={money(pieces.filter((piece) => piece.status === "sold" && piece.saleCents != null).reduce((sum, piece) => sum + (piece.saleCents ?? 0) * piece.qty, 0))}
          icon={BadgeCheck}
          tone="#c47b4a"
          pressed={past === "sold"}
          onClick={() => setPast("sold")}
        />
        <HistoryChip
          label={t("status.archiveNoun")}
          value={String(pieces.filter((piece) => piece.status === "archived").reduce((sum, piece) => sum + piece.qty, 0))}
          hint={t("history.stillInNumbers")}
          icon={Archive}
          tone="#4f7f8a"
          pressed={past === "archived"}
          onClick={() => setPast("archived")}
        />
      </div>
      {adsOn ? <AdsWidget lang={lang} ads={ads} pieces={pieces} onChange={setAds} /> : null}
      <ViewBar lang={lang} face={face} cols={cols} onFace={setFace} onCols={setCols} kinds={past === "sold" ? products : kinds} kind={past === "sold" ? product : kind} open={filterOpen} onToggle={() => setFilterOpen((open) => !open)} onKind={(id) => { if (past === "sold") setProduct(id); else setKind(id); setFilterOpen(false); }} />
      {/* Tablet landscape (1.1.4): the By product board stands beside the list instead of above it.
          The grid only exists when the board does, so an archive list (or an empty shelf) keeps the
          full width. Below lg the stacking is exactly as before. */}
      <div className={past === "sold" && soldLines.some((row) => product === "all" || row.name.toLowerCase() === product) ? "lg:grid lg:grid-cols-2 lg:items-start lg:gap-4" : undefined}>
      {past === "sold" && soldLines.some((row) => product === "all" || row.name.toLowerCase() === product) ? <SalesBoard lang={lang} title={t("history.byProduct")} rows={soldLines.filter((row) => product === "all" || row.name.toLowerCase() === product)} /> : null}
      {history.length === 0 ? (
        query.trim() ? (
          // 1.8.0: the shared search can empty History too — say that, instead of
          // "Nothing sold yet" printed directly under a SOLD chip counting sales (G-5).
          <div className="mt-6 rounded-3xl border border-line bg-panel px-6 py-8">
            <p className="font-display text-3xl">{t("floor.noMatchQuery", { q: query.trim() })}</p>
            <p className="mt-2 max-w-sm text-sm text-muted">{t("history.notEmpty")}</p>
          </div>
        ) : (
        <div className="mt-6 rounded-3xl border border-line bg-panel px-6 py-8">
          <p className="font-display text-3xl">{past === "sold" ? (product === "all" ? t("history.nothingSold") : t("history.nothingProduct")) : t("history.nothingArchived")}</p>
          <p className="mt-2 max-w-sm text-sm text-muted">
            {past === "sold" ? t("history.soldBody") : t("history.archivedBody")}
          </p>
        </div>
        )
      ) : (
        <ul key={`${past}-${layout}`} className={listClass}>
          {history.slice(0, historyWindow.count).map((piece) => (
            <PieceCard
              key={piece.id}
              piece={piece}
              layout={layout}
              lang={lang}
              onOpen={openPieceCard}
              onStatus={statusPieceCard}
              onDelete={deletePieceCard}
              onProblem={problemPieceCard}
            />
          ))}
        </ul>
      )}
      {history.length > 0 && historyWindow.hasMore ? <div ref={historyWindow.sentinelRef} aria-hidden="true" className="h-1" /> : null}
      </div>
      </>
    );
  }, [query, pieces, past, adsOn, ads, face, cols, products, kinds, product, kind, filterOpen, soldLines, history, layout, listClass, historyWindow.count, historyWindow.hasMore, openPieceCard, statusPieceCard, deletePieceCard, problemPieceCard, lang]);

  const ledgerContent = useMemo(() => {
    return (
      <>
      {/* Tablet landscape (1.1.4): the desk switch steps aside and both desks stand side by side,
          chart and advice in two columns. Below lg the switch and the single desk are untouched. */}
      <div className="grid grid-cols-2 gap-2 lg:hidden">
        {([
          ["stats", t("view.statistics")],
          ["advisor", t("view.advisor")],
        ] as const).map(([id, label]) => (
          <RippleButton
            key={id}
            nav={id}
            aria-pressed={desk === id}
            onClick={() => setDesk(id)}
            className={`press h-11 rounded-2xl border text-sm font-medium ${desk === id ? "border-line bg-panel text-ink" : "border-line/70 text-muted"}`}
          >
            {label}
          </RippleButton>
        ))}
      </div>
      {exporting ? <ExportCenter lang={lang} pieces={pieces} ads={adsOn ? ads : []} advice={brief} onClose={() => setExporting(false)} onDone={setNotice} /> : null}
      <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-5">
        <div className={desk === "stats" ? "min-w-0" : "hidden min-w-0 lg:block"}>
          <StatsDesk lang={lang} pieces={pieces} ads={ads} adsOn={adsOn} lines={brief.lines} openStats={openStats} pinnedStats={pinnedStats} foldStat={foldStat} pinStat={pinStat} />
        </div>
        <div className={desk === "advisor" ? "min-w-0" : "hidden min-w-0 lg:block"}>
          <AdvisorView
          lang={lang}
          advice={brief}
          pieces={pieces}
          ads={ads}
          logicState={logicState}
          onShowStats={showStat}
          onOpen={(piece, focus) => { setEditorFocus(focus ?? null); setEditor({ ...piece }); }}
          onPhoto={(piece, file) => {
            void compressPhoto(file).then((photo) => {
              if (!photo) return;
              void savePiece({ data: { ...piece, photo } }).then((saved) => {
                if (saved) setPieces((current) => current.map((item) => (item.id === saved.id ? saved : item)));
              });
            });
          }}
          onKeep={(piece) => {
            void savePiece({ data: { ...piece, status: "kept" } }).then((saved) => {
              if (saved) setPieces((current) => current.map((item) => (item.id === saved.id ? saved : item)));
            });
          }}
          onReturn={(piece) => {
            void savePiece({ data: { ...piece, status: "available", saleCents: null, soldOn: null, wasSold: false } }).then((saved) => {
              if (saved) setPieces((current) => current.map((item) => (item.id === saved.id ? saved : item)));
            });
          }}
          onRemove={(piece, reason) => {
            const note = piece.notes.includes(reason) ? piece.notes : `${piece.notes ? `${piece.notes} · ` : ""}${t("note.removed", { reason })}`;
            void savePiece({ data: { ...piece, status: "archived", wasSold: false, saleCents: null, soldOn: null, notes: note } }).then((saved) => {
              if (saved) {
                setPieces((current) => current.map((item) => (item.id === saved.id ? saved : item)));
                // A Remove gets the house's Reverse strip, like Sold and Delete (button audit V-5).
                setUndo({ previous: piece, name: piece.name, what: "Remove" });
                setUndoOpen(false);
              }
            });
          }}
          onFlag={(piece) => {
            void savePiece({ data: { ...piece, problem: "late" } }).then((saved) => {
              if (saved) setPieces((current) => current.map((item) => (item.id === saved.id ? saved : item)));
            });
          }}
          />
        </div>
      </div>
      </>
    );
  }, [desk, exporting, pieces, ads, adsOn, brief, openStats, pinnedStats, foldStat, pinStat, lang, logicState]);

  return (
    <main
      className="mx-auto min-h-dvh w-full max-w-3xl px-4 pb-28 lg:max-w-none lg:px-8"
      onTouchStart={(event) => {
        touchX.current = event.changedTouches[0]?.clientX ?? 0;
      }}
      onTouchEnd={(event) => {
        const dx = (event.changedTouches[0]?.clientX ?? 0) - touchX.current;
        if (Math.abs(dx) < 56) return;
        const order: View[] = ["floor", "history", "ledger"];
        const index = order.indexOf(view);
        const step = dx < 0 ? 1 : -1;
        const next = order[(index + step + order.length) % order.length];
        setView(next);
        rippleNav(next);
      }}
    >
      <header ref={topRef} className="shelf-top sticky top-0 z-30 -mx-4 flex items-start justify-between gap-3 bg-canvas px-4 pt-[max(0.875rem,calc(env(safe-area-inset-top)+0.625rem))] pb-3 lg:-mx-8 lg:px-8">
        <Wordmark className="text-[2.156rem]" />
        {/* Two-storey corner (1.2.6, Oscar's word): Add owns the top-right corner alone, and
            Day/Night, Export and Settings step down to a smaller second row beneath it, so the
            shelf grows taller and the cluster reads at a glance. The Tron beams anchor to the
            shelf's bottom edge, so they follow the taller shelf on their own. */}
        <div className="flex flex-col items-end gap-1.5">
          <button type="button" aria-label={t("header.add")} className="press grid size-9 place-items-center rounded-full bg-accent text-accent-ink" onClick={() => { setFilterOpen(false); setEditorFocus(null); setEditor(emptyInput()); }}>
            <Plus className="size-4" strokeWidth={1.75} />
          </button>
          <div className="flex items-center gap-1.5">
            <button type="button" aria-label={isLightTheme(theme) ? t("header.night") : t("header.day")} className="press grid size-7 place-items-center rounded-full border border-line" onClick={flipTheme}>
              {isLightTheme(theme) ? <Moon className="size-3" strokeWidth={1.75} /> : <Sun className="size-3" strokeWidth={1.75} />}
            </button>
            {/* Direct access to the Advisor (1.21.0, Oscar's word): Faro's small compass,
                studied in Faro's shell — a small compass icon button seated in the top
                bar's icon row, one tap straight to the Advisor, no label on the working
                icon. Here it opens the Ledger with the Advisor desk raised. */}
            <button type="button" aria-label={t("header.ask")} className="press grid size-7 place-items-center rounded-full border border-line" onClick={() => { setFilterOpen(false); setDesk("advisor"); setView("ledger"); }}>
              <Compass className="size-3" strokeWidth={1.75} />
            </button>
            {/* Export lives in the header (1.1.3, Faro's placement) — since 1.2.6 on the lower row. */}
            <button type="button" aria-label={t("header.export")} aria-haspopup="dialog" className="press grid size-7 place-items-center rounded-full border border-line" onClick={() => setExporting(true)}>
              <FileDown className="size-3" strokeWidth={1.75} />
            </button>
            <button type="button" aria-label={t("view.settings")} className="press grid size-7 place-items-center rounded-full border border-line" onClick={() => { setFilterOpen(false); setOpenSettings([]); setWipe([]); setWipeAsk(false); setSettings(true); }}>
              <SlidersHorizontal className="size-3" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </header>

      <div className="relative mt-5">
        <section className={`${panel("floor")} bloom`}>
          {floorContent}
        </section>

        <section className={`${panel("history")} bloom`}>
          {historyContent}
        </section>

        <section className={`${panel("ledger")} bloom`}>
          {ledgerContent}
        </section>
      </div>

      {undo && !undoOpen && (undo.what === "Sold" || undo.what === "Delete" || undo.what === "Remove") ? (
        <div className="fixed inset-x-0 bottom-[4.75rem] z-20 mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-4 lg:max-w-none lg:px-8">
          <p className="min-w-0 rounded-full border border-line bg-panel px-4 py-2 text-sm text-ink">{undo.name} · {undo.what === "Sold" ? t("status.sold") : undo.what === "Delete" ? t("undo.deleted") : t("undo.removed")}</p>
          <button type="button" className="press h-10 shrink-0 rounded-full border border-line bg-canvas px-4 text-sm text-ink" onClick={() => setUndoOpen(true)}>{t("undo.reverse")}</button>
        </div>
      ) : null}

      <nav ref={dockRef} className="shelf-dock fixed inset-x-0 bottom-0 z-20 border-t border-line bg-canvas px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <Swap
          fill
          value={view}
          onChange={setView}
          options={[
            { id: "floor", label: t("nav.main") },
            { id: "history", label: t("view.history") },
            { id: "ledger", label: t("view.statistics") },
          ]}
        />
      </nav>

      {editor ? (
        <Editor
          lang={lang}
          initial={editor}
          focus={editorFocus}
          onClose={() => { setEditor(null); setEditorFocus(null); }}
          known={pieces}
          onSave={(input) => void onSave(input).catch((err: unknown) => setNotice(err instanceof Error ? err.message : t("editor.couldNotSave")))}
          onImport={
            editor.id
              ? undefined
              : async (rows) => {
                  // 1.8.0: the tray awaits this — its success screen certifies the count
                  // the write returned, and a failed write shows as a failure there.
                  const res = await importPieces({ data: rows });
                  setPieces(res.pieces);
                  setNotice(t(res.imported === 1 ? "import.rowsOne" : "import.rowsOther", { n: res.imported }));
                  if (rows.every((row) => row.status === "archived")) setChip("archived");
                  setView("floor");
                  return res.imported;
                }
          }
          onTray={
            editor.id
              ? undefined
              : async (payload) => {
                  const res = await applyTrayImport({ data: { add: payload.add, update: payload.update } });
                  setPieces(res.pieces);
                  setNotice(`${t(res.added === 1 ? "import.addedOne" : "import.addedOther", { n: res.added })}${res.updated ? t("import.completedPart", { n: res.updated }) : ""}`);
                  setView("floor");
                  return { added: res.added, updated: res.updated };
                }
          }
        />
      ) : null}

      {confirmId ? (
        <Overlay onClose={() => setConfirmId(null)}>
          <p className="font-display text-2xl">{t("delete.title")}</p>
          <p className="mt-2 text-sm text-muted">{t("delete.body")}</p>
          <div className="mt-5 flex gap-2">
            <button
              type="button"
              className="press h-11 rounded-full bg-danger px-4 text-sm text-white"
              onClick={() => {
                const id = confirmId;
                const previous = pieces.find((item) => item.id === id);
                setConfirmId(null);
                if (!id || !previous) return;
                void deletePiece({ data: id }).then((next) => {
                  setPieces(next);
                  setUndo({ previous, name: previous.name, what: "Delete" });
                  setUndoOpen(false);
                });
              }}
            >
              {t("common.delete")}
            </button>
            <button type="button" className="press h-11 rounded-full border border-line px-4 text-sm" onClick={() => setConfirmId(null)}>
              {t("common.cancel")}
            </button>
          </div>
        </Overlay>
      ) : null}

      {ask ? (
        <Overlay onClose={() => setAsk(null)}>
          <p className="font-display text-2xl">{ask.title}</p>
          <p className="mt-2 text-sm text-muted">{ask.detail}</p>
          <div className="mt-5 flex gap-2">
            <button type="button" className="press h-11 rounded-full bg-accent px-4 text-sm font-medium text-accent-ink" onClick={commitAsk}>{t("common.confirm")}</button>
            <button type="button" className="press h-11 rounded-full border border-line px-4 text-sm" onClick={() => setAsk(null)}>{t("common.cancel")}</button>
          </div>
        </Overlay>
      ) : null}

      {undoOpen && undo ? (
        <Overlay onClose={() => setUndoOpen(false)}>
          <p className="font-display text-2xl">{undo.what === "Delete" ? t("undo.addBack", { name: undo.name }) : undo.what === "Remove" ? t("undo.putBack", { name: undo.name }) : t("undo.putBackAs", { name: undo.name, status: t(undo.previous.status === "incoming" ? "status.incoming" : "status.available") })}</p>
          <p className="mt-2 text-sm text-muted">{undo.what === "Delete" ? t("undo.detailDelete") : undo.what === "Remove" ? t("undo.detailRemove") : t("undo.detailSale")}</p>
          <div className="mt-5 flex gap-2">
            <button type="button" className="press h-11 rounded-full bg-accent px-4 text-sm font-medium text-accent-ink" onClick={commitUndo}>{undo.what === "Delete" ? t("undo.addItBack") : t("undo.putItBack")}</button>
            <button type="button" className="press h-11 rounded-full border border-line px-4 text-sm" onClick={() => setUndoOpen(false)}>{t("common.cancel")}</button>
          </div>
        </Overlay>
      ) : null}

      {settings ? (
        <Overlay onClose={() => setSettings(false)}>
          <p className="font-display text-2xl">{t("view.settings")}</p>
          <button
            type="button"
            role="checkbox"
            aria-checked={SETTING_FOLDS.every((id) => openSettings.includes(id))}
            onClick={() => setOpenSettings(SETTING_FOLDS.every((id) => openSettings.includes(id)) ? [] : [...SETTING_FOLDS])}
            className="press mt-4 flex items-center gap-2 text-sm text-ink"
          >
            <span className={`grid size-4 place-items-center rounded border ${SETTING_FOLDS.every((id) => openSettings.includes(id)) ? "border-accent bg-accent text-accent-ink" : "border-line bg-canvas"}`}>
              {SETTING_FOLDS.every((id) => openSettings.includes(id)) ? <Check className="size-3" strokeWidth={2.75} /> : null}
            </span>
            {SETTING_FOLDS.every((id) => openSettings.includes(id)) ? t("settings.foldAll") : t("settings.unfoldAll")}
          </button>
          <div className="mt-3 space-y-2">
            <SettingFold title={t("settings.theme")} icon={<Palette className="size-[18px]" strokeWidth={1.75} />} open={openSettings.includes("theme")} onToggle={() => setOpenSettings((current) => current.includes("theme") ? current.filter((id) => id !== "theme") : [...current, "theme"])}>
              <div className="grid grid-cols-2 gap-2">
                {THEMES.map((item) => (
                  <RippleButton
                    key={item.id}
                    ink={item.accent}
                    aria-pressed={theme === item.id}
                    onClick={() => {
                      setTheme(item.id);
                      applyTheme(item.id);
                      void saveTheme({ data: item.id });
                    }}
                    className={`press flex items-center gap-3 rounded-2xl border px-3 py-2 text-left text-sm ${theme === item.id ? "border-accent bg-accent-soft" : "border-line"}`}
                  >
                    <span className="size-7 shrink-0 rounded-full border border-line" style={{ background: item.color, boxShadow: `inset -8px 0 0 ${item.accent}` }} />
                    {item.label}
                  </RippleButton>
                ))}
              </div>
            </SettingFold>
            <SettingFold title={t("settings.language")} icon={<Globe className="size-[18px]" strokeWidth={1.75} />} open={openSettings.includes("lang")} onToggle={() => setOpenSettings((current) => current.includes("lang") ? current.filter((id) => id !== "lang") : [...current, "lang"])}>
              <div className="grid grid-cols-2 gap-2">
                {([{ id: "en", label: "English" }, { id: "es", label: "Español" }] as const).map((item) => (
                  <RippleButton
                    key={item.id}
                    aria-pressed={lang === item.id}
                    onClick={() => {
                      setLang(item.id);
                      void saveLang({ data: item.id });
                    }}
                    className={`press flex items-center gap-3 rounded-2xl border px-3 py-2 text-left text-sm ${lang === item.id ? "border-accent bg-accent-soft" : "border-line"}`}
                  >
                    {item.label}
                  </RippleButton>
                ))}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted">{t("settings.language.note")}</p>
            </SettingFold>
            <SettingFold title={t("settings.ads")} icon={<Megaphone className="size-[18px]" strokeWidth={1.75} />} open={openSettings.includes("ads")} onToggle={() => setOpenSettings((current) => current.includes("ads") ? current.filter((id) => id !== "ads") : [...current, "ads"])}>
              <button
                type="button"
                aria-pressed={adsOn}
                onClick={() => {
                  const next = !adsOn;
                  setAdsOn(next);
                  void saveAds({ data: next });
                }}
                className="press flex w-full items-center justify-between gap-3 rounded-2xl border border-line px-4 py-3 text-left"
              >
                <span>
                  <span className="block text-sm">{t("settings.ads")}</span>
                  <span className="mt-0.5 block text-xs text-muted">{t("settings.ads.note")}</span>
                </span>
                <span className={`grid h-7 w-12 place-items-center rounded-full text-xs ${adsOn ? "text-[#f6f3ec]" : "bg-canvas text-muted"}`} style={adsOn ? { background: litTone("#7d5a86") } : undefined}>{adsOn ? t("common.on") : t("common.off")}</span>
              </button>
            </SettingFold>
            <SettingFold title={t("settings.backup")} icon={<DatabaseBackup className="size-[18px]" strokeWidth={1.75} />} open={openSettings.includes("backup")} onToggle={() => setOpenSettings((current) => current.includes("backup") ? current.filter((id) => id !== "backup") : [...current, "backup"])}>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="press h-11 rounded-full border border-line px-4 text-sm"
                  onClick={() => {
                    const blob = new Blob([JSON.stringify({ app: "ventory", version: 2, exportedAt: new Date().toISOString(), pieces, ads, marks }, null, 2)], { type: "application/json" });
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = `ventory-backup-${todayISO()}.json`;
                    link.click();
                    URL.revokeObjectURL(url);
                  }}
                >
                  {t("backup.export")}
                </button>
                <label className="press inline-flex h-11 cursor-pointer items-center rounded-full border border-line px-4 text-sm">
                  {t("backup.restore")}
                  <input
                    type="file"
                    accept="application/json"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (!file) return;
                      void file.text().then(async (text) => {
                        // A file that is not JSON gets a human answer, not the parser's (button audit V-8).
                        let data: unknown;
                        try {
                          data = JSON.parse(text);
                        } catch {
                          throw new Error(t("backup.notBackup"));
                        }
                        const next = await replaceFloor({ data });
                        setPieces(next);
                        void loadFloor().then((floor) => setChecks(floor.checkpoints)).catch(() => {});
                        setNotice(t("backup.restored"));
                      }).catch((err: unknown) => setNotice(err instanceof Error ? err.message : t("backup.couldNotImport")));
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="press h-11 rounded-full border border-line px-4 text-sm"
                  onClick={() => {
                    void createCheckpoint({ data: `Manual ${todayISO()}` }).then((next) => {
                      setChecks(next);
                      setNotice(t("backup.saved"));
                    });
                  }}
                >
                  {t("backup.save")}
                </button>
              </div>
              {checks.length ? (
                <>
                  <ul className="mt-3 space-y-2">
                    {checks.map((check) => (
                      <li key={check.id} className="flex items-center justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block truncate text-sm">{check.label}</span>
                          <span className="block text-xs text-faint">
                            {new Date(check.createdAt).toLocaleDateString(lang === "es" ? "es" : "en-US", { month: "short", day: "numeric", year: "numeric" })}
                            {check.count != null ? ` · ${check.count} ${check.count === 1 ? t("common.piece") : t("common.pieces")}` : ""}
                          </span>
                        </span>
                        <button
                          type="button"
                          className="press h-9 shrink-0 rounded-full border border-line px-3 text-sm"
                          onClick={() => setCheckAsk({ id: check.id, label: check.label })}
                        >
                          {t("backup.restore")}
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-faint">{t("backup.kept12")}</p>
                </>
              ) : null}
            </SettingFold>
            <SettingFold title={t("settings.sample")} icon={<LayoutGrid className="size-[18px]" strokeWidth={1.75} />} open={openSettings.includes("sample")} onToggle={() => setOpenSettings((current) => current.includes("sample") ? current.filter((id) => id !== "sample") : [...current, "sample"])}>
              <p className="text-sm">
                {sampleComplete
                  ? t("sample.stateComplete")
                  : legacyPieces.length && !samplePieces.length
                    ? t("sample.stateLegacy")
                    : sampleOn
                      ? t("sample.statePart")
                      : t("sample.stateOff")}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                {legacyPieces.length && !samplePieces.length
                  ? t("sample.bodyLegacy", { n: legacyPieces.length, names: legacyPieces.map((piece) => piece.name).join(", ") })
                  : sampleOn
                    ? t("sample.bodyOn", { n: samplePieces.length + legacyPieces.length, pieceWord: samplePieces.length + legacyPieces.length === 1 ? t("common.piece") : t("common.pieces"), ads: sampleAds.length, adWord: sampleAds.length === 1 ? t("common.record") : t("common.records") })
                    : t("sample.bodyOff", { pieces: sampleSet.pieces, ads: sampleSet.ads })}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {!sampleComplete ? (
                  <button type="button" className="press h-11 rounded-full bg-accent px-4 text-sm font-medium text-accent-ink" onClick={loadSampleFloor}>
                    {sampleOn ? t("sample.update") : t("sample.load")}
                  </button>
                ) : null}
                {sampleOn ? (
                  <button type="button" className="press h-11 rounded-full border border-danger px-4 text-sm text-danger" onClick={() => setSampleAsk(true)}>
                    {t("sample.remove")}
                  </button>
                ) : null}
              </div>
            </SettingFold>
            <SettingFold title={t("settings.security")} icon={<ShieldCheck className="size-[18px]" strokeWidth={1.75} />} open={openSettings.includes("security")} onToggle={() => setOpenSettings((current) => current.includes("security") ? current.filter((id) => id !== "security") : [...current, "security"])}>
              <FingerprintControl />
            </SettingFold>
            <SettingFold title={t("settings.remove")} icon={<Trash2 className="size-[18px]" strokeWidth={1.75} />} open={openSettings.includes("remove")} onToggle={() => setOpenSettings((current) => current.includes("remove") ? current.filter((id) => id !== "remove") : [...current, "remove"])}>
              <p className="mb-3 text-xs leading-relaxed text-muted">{t("remove.note")}</p>
              <div className="space-y-1">
                {wipeRows.map((row) => {
                  const on = wipe.includes(row.id);
                  const empty = row.count === 0;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      disabled={empty}
                      onClick={() => setWipe((current) => (current.includes(row.id) ? current.filter((id) => id !== row.id) : [...current, row.id]))}
                      className={`flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-sm ${empty ? "text-faint" : "press text-ink"}`}
                    >
                      <span className={`grid size-4 shrink-0 place-items-center rounded border ${on && !empty ? "border-danger bg-danger-soft text-danger" : "border-line bg-canvas"}`}>
                        {on && !empty ? <Check className="size-3" strokeWidth={2.75} /> : null}
                      </span>
                      <span className="min-w-0 flex-1">{row.label}</span>
                      <span className="tabular-nums text-muted">{row.count}</span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={!wipePicked.length}
                onClick={() => setWipeAsk(true)}
                className="press mt-3 h-11 rounded-full border border-danger px-4 text-sm text-danger disabled:opacity-40"
              >
                {t("remove.selected")}
              </button>
            </SettingFold>
          </div>
          <div className="mt-2 space-y-2">
            <AccountCard />
            <SignOutCard />
          </div>
          <p className="mt-4 pb-1 text-center text-xs text-faint">{t("settings.version", { v: APP_VERSION })}</p>
        </Overlay>
      ) : null}

      {sampleAsk ? (
        <Overlay onClose={() => setSampleAsk(false)}>
          <p className="font-display text-2xl">{t("sample.removeTitle")}</p>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            {t("sample.removeBody", { n: samplePieces.length + legacyPieces.length, pieceWord: samplePieces.length + legacyPieces.length === 1 ? t("common.piece") : t("common.pieces"), ads: sampleAds.length, adWord: sampleAds.length === 1 ? t("common.record") : t("common.records") })}
            {legacyPieces.length ? t("sample.removeLegacy", { names: legacyPieces.map((piece) => piece.name).join(", ") }) : ""}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              className="press h-11 rounded-full border border-danger bg-danger-soft px-4 text-sm font-medium text-danger"
              onClick={() => {
                void removeSamples().then((next) => {
                  setPieces(next.pieces);
                  setAds(next.ads);
                  setSampleAsk(false);
                  setNotice(t(next.removedPieces === 1 ? "sample.removedOne" : "sample.removedOther", { n: next.removedPieces }));
                }).catch((err: unknown) => {
                  setSampleAsk(false);
                  setNotice(err instanceof Error ? err.message : t("sample.couldNotRemove"));
                });
              }}
            >
              {t("common.remove")}
            </button>
            <button type="button" className="press h-11 rounded-full border border-line px-4 text-sm" onClick={() => setSampleAsk(false)}>{t("common.cancel")}</button>
          </div>
        </Overlay>
      ) : null}

      {checkAsk ? (
        <Overlay onClose={() => setCheckAsk(null)}>
          <p className="font-display text-2xl">{t("backup.restoreTitle")}</p>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            {t("backup.restoreBody", { label: checkAsk.label })}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              className="press h-11 rounded-full bg-accent px-4 text-sm font-medium text-accent-ink"
              onClick={() => {
                const target = checkAsk;
                setCheckAsk(null);
                if (!target) return;
                void restoreCheckpoint({ data: target.id }).then((next) => {
                  setPieces(next);
                  void loadFloor().then((floor) => {
                    setAds(floor.ads);
                    setMarks(floor.marks);
                    setChecks(floor.checkpoints);
                  }).catch(() => {});
                  setNotice(t("backup.restored"));
                }).catch((err: unknown) => setNotice(err instanceof Error ? err.message : t("backup.couldNotRestore")));
              }}
            >
              {t("backup.restore")}
            </button>
            <button type="button" className="press h-11 rounded-full border border-line px-4 text-sm" onClick={() => setCheckAsk(null)}>{t("common.cancel")}</button>
          </div>
        </Overlay>
      ) : null}

      {wipeAsk ? (
        <Overlay onClose={() => { if (!wiping) setWipeAsk(false); }}>
          <p className="font-display text-2xl">{t("remove.title")}</p>
          <ul className="mt-3 space-y-1 text-sm">
            {wipePicked.map((row) => (
              <li key={row.id} className="flex justify-between gap-3">
                <span>{row.label}</span>
                <span className="tabular-nums text-muted">{row.count}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm leading-relaxed text-muted">{t("remove.onlyListed")}</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" disabled={wiping} className="press h-11 rounded-full border border-danger bg-danger-soft px-4 text-sm font-medium text-danger disabled:opacity-40" onClick={commitWipe}>{wiping ? t("remove.removing") : t("common.remove")}</button>
            <button type="button" disabled={wiping} className="press h-11 rounded-full border border-line px-4 text-sm" onClick={() => setWipeAsk(false)}>{t("common.cancel")}</button>
          </div>
        </Overlay>
      ) : null}
    </main>
  );
}

function readStatList(key: string) {
  try {
    if (typeof localStorage === "undefined") return [];
    const parsed = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function barsOf(pieces: Piece[], key: (piece: Piece) => string, lang: Lang = "en") {
  const map = new Map<string, number>();
  for (const piece of pieces) {
    const label = key(piece).trim() || tx(lang, "stats.unlabeled");
    map.set(label, (map.get(label) ?? 0) + piece.qty);
  }
  return [...map.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);
}

function shortMoney(cents: number) {
  const amount = Math.abs(cents) / 100;
  if (amount >= 1000) return `$${(amount / 1000).toFixed(1)}k`;
  return `$${Math.round(amount)}`;
}

function SalesBoard({ title, rows, bare, lang = "en" }: { title: string; rows: SaleLine[]; bare?: boolean; lang?: Lang }) {
  return (
    <div className={bare ? "" : "framed mt-4 rounded-3xl bg-panel p-4"}>
      {bare ? null : <p className="text-xs font-medium tracking-wide text-faint uppercase">{title}</p>}
      {rows.length === 0 ? <p className={`${bare ? "" : "mt-3 "}text-sm text-muted`}>{tx(lang, "board.noSales")}</p> : bare ? (
        <>
          <div className="mb-2 flex items-center gap-4 text-[11px] text-muted" aria-hidden>
            <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-3 rounded-full" style={{ background: `color-mix(in srgb, var(--v-muted) 42%, var(--v-panel-2))` }} />{tx(lang, "board.cameIn")}</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-3 rounded-full" style={{ background: litTone("#5f8f72") }} />{tx(lang, "board.leftAfterCost")}</span>
          </div>
          <ul className="border-t border-line">
            {rows.map((row, index) => {
              const peak = Math.max(1, ...rows.map((r) => r.revenue));
              const keptShare = row.costedRevenue ? row.costedProfit! / row.costedRevenue : null;
              const kept = keptShare == null ? 0 : Math.max(0, Math.min(1, keptShare));
              const green = litTone("#5f8f72");
              return (
                <li key={row.name} className="row-in border-b border-line py-2.5 last:border-b-0" style={{ animationDelay: `${Math.min(index * 35, 350)}ms` }}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 text-sm text-ink">{row.name}</span>
                    <span className={`shrink-0 font-display text-lg leading-none tabular-nums ${row.profit < 0 ? "text-danger" : ""}`}>{cash(row.profit)}</span>
                  </div>
                  <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-panel-2" aria-hidden>
                    <span className="bar-fill flex h-full overflow-hidden rounded-full" style={{ width: `${Math.max(3, (row.revenue / peak) * 100)}%`, background: `color-mix(in srgb, var(--v-muted) 42%, var(--v-panel-2))`, animationDelay: `${Math.min(index * 35, 350)}ms` }}>
                      <span className="lit-bar block h-full rounded-full" style={{ width: `${kept * 100}%`, background: row.profit < 0 ? "var(--v-danger)" : green, ["--glow" as string]: green }} />
                    </span>
                  </span>
                  <span className="mt-1 block text-xs tabular-nums text-muted">{tx(lang, "board.line", { count: row.count, soldWord: tx(lang, row.count === 1 ? "board.soldOne" : "board.soldOther"), amount: cash(row.revenue), suffix: `${keptShare != null ? tx(lang, "board.keptSuffix", { pct: Math.round(keptShare * 100) }) : row.revenue > 0 ? tx(lang, "board.costSuffix") : ""}${row.unpriced ? tx(lang, "board.unpricedSuffix", { n: row.unpriced }) : ""}` })}</span>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <>
          <div className={`${bare ? "" : "mt-3 "}grid grid-cols-[1fr_2.75rem_4.75rem_4.75rem] gap-2 border-b border-line pb-2 text-[10px] font-medium tracking-widest text-faint uppercase`}>
            <span>{tx(lang, "board.product")}</span>
            <span className="text-right">{tx(lang, "status.sold")}</span>
            <span className="text-right">{tx(lang, "board.in")}</span>
            <span className="text-right">{tx(lang, "board.left")}</span>
          </div>
          <ul className="divide-y divide-line">
            {rows.map((row, index) => (
              <li key={row.name} className="row-in grid grid-cols-[1fr_2.75rem_4.75rem_4.75rem] items-baseline gap-2 py-2 text-sm" style={{ animationDelay: `${Math.min(index * 45, 270)}ms` }}>
                <span className="min-w-0">
                  <span className="block">{row.name}</span>
                  {row.unpriced ? <span className="block text-[10px] text-muted">{tx(lang, "board.noPrice", { n: row.unpriced })}</span> : null}
                </span>
                <span className="text-right tabular-nums">{row.count}</span>
                <span className="text-right tabular-nums">{money(row.revenue)}</span>
                <span className={`text-right tabular-nums ${row.profit < 0 ? "text-danger" : ""}`}>{money(row.profit)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Ring({ title, parts, bare, lang = "en" }: { title: string; parts: { label: string; value: number; color: string }[]; bare?: boolean; lang?: Lang }) {
  const shown = parts.filter((part) => part.value > 0).map((part) => ({ ...part, color: litTone(part.color) }));
  const total = shown.reduce((sum, part) => sum + part.value, 0);
  const radius = 42;
  const turn = 2 * Math.PI * radius;
  let walked = 0;
  return (
    <div className={bare ? "" : "rounded-3xl border border-line bg-panel p-4"}>
      {bare ? null : <p className="text-xs font-medium tracking-wide text-faint uppercase">{title}</p>}
      {total === 0 ? <p className={`${bare ? "" : "mt-3 "}text-sm text-muted`}>{tx(lang, "stats.nothingMeasure")}</p> : (
        <div className={`${bare ? "" : "mt-3 "}flex items-center gap-4`}>
          <div className="relative size-24 shrink-0">
            <svg viewBox="0 0 120 120" className="size-24 -rotate-90">
              <circle cx="60" cy="60" r={radius} fill="none" stroke="var(--v-panel-2)" strokeWidth="12" />
              {shown.map((part) => {
                const gap = shown.length > 1 ? 3 : 0;
                const length = Math.max(1, (part.value / total) * turn - gap);
                // 1.0.6: the sweep is timed by arc position — each segment
                // starts when the sweep reaches it and grows for its share
                // of an 800ms turn, settling on the dash set below.
                const delay = Math.round((walked / turn) * 800);
                const duration = Math.max(60, Math.round((length / turn) * 800));
                const slice = (
                  <circle
                    key={part.label}
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="none"
                    stroke={part.color}
                    strokeWidth="12"
                    strokeDasharray={`${length} ${turn - length}`}
                    strokeDashoffset={-walked}
                    className="ring-arc"
                    style={{ animationDelay: `${delay}ms`, animationDuration: `${duration}ms` }}
                  />
                );
                walked += length + gap;
                return slice;
              })}
            </svg>
            <div className="absolute inset-0 grid place-items-center">
              <p className="font-display text-xl tabular-nums">{total}</p>
            </div>
          </div>
          <ul className="min-w-0 flex-1 space-y-1.5">
            {shown.map((part) => (
              <li key={part.label} className="flex items-center justify-between gap-2 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: part.color }} />
                  <span>{part.label}</span>
                </span>
                <span className="tabular-nums text-muted">{part.value} · {Math.round((part.value / total) * 100)}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Columns({ title, rows, empty, lang = "en" }: { title: string; rows: { label: string; value: number }[]; empty?: string; lang?: Lang }) {
  const shown = rows.filter((row) => row.value > 0);
  const peak = Math.max(1, ...shown.map((row) => row.value));
  return (
    <div className="rounded-3xl border border-line bg-panel p-4">
      <p className="text-xs font-medium tracking-wide text-faint uppercase">{title}</p>
      {shown.length === 0 ? <p className="mt-3 text-sm text-muted">{empty ?? tx(lang, "stats.nothingMeasure")}</p> : (
        <ul className="mt-3 space-y-2.5">
          {shown.map((row, index) => (
            <li key={row.label} className="row-in flex items-center gap-3 text-sm" style={{ animationDelay: `${Math.min(index * 45, 270)}ms` }}>
              <span className="w-24 min-w-0 shrink-0 truncate text-muted">{row.label}</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-panel-2">
                <span className="bar-fill block h-full rounded-full bg-accent" style={{ width: `${Math.max(4, Math.round((row.value / peak) * 100))}%` }} />
              </span>
              <span className="w-8 shrink-0 text-right tabular-nums">{row.value}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ViewBar({
  face,
  cols,
  onFace,
  onCols,
  kinds,
  kind,
  open,
  onToggle,
  onKind,
  lang = "en",
}: {
  face: Face;
  cols: 2 | 3 | 4;
  onFace: (face: Face) => void;
  onCols: (cols: 2 | 3 | 4) => void;
  kinds: { id: string; label: string }[];
  kind: string;
  open: boolean;
  onToggle: () => void;
  onKind: (id: string) => void;
  lang?: Lang;
}) {
  return (
    <div className="relative mt-3 flex items-center gap-4">
      <RippleButton
        aria-label={tx(lang, "viewbar.filter")}
        aria-expanded={open}
        onClick={onToggle}
        className={`press grid size-10 shrink-0 place-items-center rounded-2xl border ${kind !== "all" ? "border-accent bg-accent text-accent-ink" : "border-line bg-canvas text-ink"}`}
      >
        <Funnel className="size-4" strokeWidth={1.75} />
      </RippleButton>
      <div className="grid h-10 min-w-0 flex-1 grid-cols-4 rounded-2xl border border-line bg-canvas p-0.5">
        {([
          ["large", tx(lang, "viewbar.large"), Rows2],
          ["medium", tx(lang, "viewbar.medium"), RectangleHorizontal],
          ["list", tx(lang, "viewbar.list"), List],
          ["grid", cols === 2 ? tx(lang, "viewbar.grid") : `${tx(lang, "viewbar.grid")} ×${cols}`, LayoutGrid],
        ] as const).map(([id, label, Icon]) => {
          const on = face === id;
          return (
            <RippleButton
              key={id}
              aria-pressed={on}
              className={`press flex min-w-0 items-center justify-center gap-1 rounded-xl px-1 text-[11px] ${on ? "bg-panel text-accent" : "text-muted"}`}
              onClick={() => {
                if (id === "grid" && face === "grid") {
                  onCols(cols === 4 ? 2 : ((cols + 1) as 2 | 3 | 4));
                  return;
                }
                onFace(id);
              }}
            >
              <Icon className="size-3.5 shrink-0" strokeWidth={1.75} />
              <span className="truncate">{label}</span>
            </RippleButton>
          );
        })}
      </div>
      {open ? (
        <div className="absolute top-full left-0 z-30 mt-2 w-52 rounded-2xl border border-line bg-panel p-1.5">
          <RippleButton
            aria-pressed={kind === "all"}
            className={`press block h-10 w-full rounded-xl px-3 text-left text-sm ${kind === "all" ? "bg-accent-soft" : ""}`}
            onClick={() => onKind("all")}
          >
            {tx(lang, "viewbar.allProducts")}
          </RippleButton>
          {kinds.length === 0 ? <p className="px-3 py-2 text-sm text-muted">{tx(lang, "viewbar.noTypes")}</p> : kinds.map((item) => (
            <RippleButton
              key={item.id}
              aria-pressed={kind === item.id}
              className={`press block h-10 w-full truncate rounded-xl px-3 text-left text-sm ${kind === item.id ? "bg-accent-soft" : ""}`}
              onClick={() => onKind(item.id)}
            >
              {item.label}
            </RippleButton>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function HistoryChip({
  label,
  value,
  hint,
  icon: Icon,
  tone: rawTone,
  pressed,
  onClick,
}: {
  label: string;
  value: string;
  hint: string;
  icon: typeof Package;
  tone: string;
  pressed: boolean;
  onClick: () => void;
}) {
  const tone = litTone(rawTone);
  // The Summary tiles' material (1.2.4) comes to History (1.2.5, Oscar's word):
  // the light pools at the left where the disc sits, the border is an aura, the
  // disc is the same small jewel and the label wears the card's colour. Same
  // box, same press behaviour; only the material changed.
  return (
    <RippleButton
      ink={tone}
      aria-pressed={pressed}
      onClick={onClick}
      className="press flex items-center gap-3 rounded-2xl border px-3 py-3 text-left"
      style={{
        background: `linear-gradient(100deg, color-mix(in srgb, ${tone} ${pressed ? 40 : 30}%, var(--v-panel)) 0%, color-mix(in srgb, ${tone} ${pressed ? 22 : 13}%, var(--v-panel)) 55%, var(--v-panel) 135%)`,
        borderColor: pressed ? tone : `color-mix(in srgb, ${tone} 55%, transparent)`,
        boxShadow: `${pressed ? `inset 0 0 0 1.5px ${tone}, ` : ""}inset 0 1px 0 rgba(255, 255, 255, 0.07), 0 12px 24px -14px ${tone}`,
        color: "var(--v-ink)",
      }}
    >
      <span
        className="grid size-9 shrink-0 place-items-center rounded-full"
        style={{
          background: `linear-gradient(145deg, color-mix(in srgb, ${tone} 82%, #ffffff) 0%, ${tone} 55%, color-mix(in srgb, ${tone} 76%, #000000) 100%)`,
          color: toneInk("#f6f3ec"),
          boxShadow: `0 6px 14px -6px ${tone}, inset 0 1px 0 rgba(255, 255, 255, 0.35)`,
        }}
      >
        <Icon className="size-4" strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        <span
          className="block text-[11px] font-semibold tracking-[0.14em] uppercase"
          style={{ color: `color-mix(in srgb, ${tone} 72%, var(--v-ink))` }}
        >
          {label}
        </span>
        <span className="block truncate font-display text-2xl leading-none tabular-nums">{value}</span>
        <span className="mt-1 block truncate text-[11px] text-muted">{hint}</span>
      </span>
    </RippleButton>
  );
}

function Summary({
  label,
  value,
  hint,
  icon: Icon,
  tone: rawTone,
  pressed,
  dimmed,
  onClick,
}: {
  label: string;
  value: string;
  hint: string;
  icon: typeof Package;
  tone: string;
  pressed: boolean;
  dimmed: boolean;
  onClick: () => void;
}) {
  // Faro's Central logic (its .lenses): with nothing picked, every chip wears
  // its colour at full beauty; picking one keeps it lit (deeper wash + ring)
  // and the rest humble themselves — opacity .62, saturate(.7).
  // Presentation polish (1.2.4, Oscar's word: colour, polished): the flat wash
  // became a gradient that pools its light at the top and settles into the
  // panel at the value; the border softens to an aura of the tone instead of a
  // hard outline; the icon disc is a small jewel — gradient, top highlight and
  // a coloured glow — and the label wears its tile's colour lifted toward ink.
  // Same box, same lens behaviour; only the material changed.
  const tone = litTone(rawTone);
  return (
    <RippleButton
      ink={tone}
      aria-pressed={pressed}
      onClick={onClick}
      className="press sum-chip flex min-h-32 flex-col rounded-3xl border px-4 py-3.5 text-left"
      style={{
        background: `linear-gradient(155deg, color-mix(in srgb, ${tone} ${pressed ? 40 : 30}%, var(--v-panel)) 0%, color-mix(in srgb, ${tone} ${pressed ? 22 : 13}%, var(--v-panel)) 55%, var(--v-panel) 135%)`,
        borderColor: pressed ? tone : `color-mix(in srgb, ${tone} 55%, transparent)`,
        boxShadow: `${pressed ? `inset 0 0 0 1.5px ${tone}, ` : ""}inset 0 1px 0 rgba(255, 255, 255, 0.07), 0 12px 24px -14px ${tone}`,
        opacity: dimmed ? 0.62 : undefined,
        filter: dimmed ? "saturate(.7)" : undefined,
      }}
    >
      <span className="flex items-center justify-between gap-2">
        <span
          className="text-[11px] font-semibold tracking-[0.16em] uppercase"
          style={{ color: `color-mix(in srgb, ${tone} 72%, var(--v-ink))` }}
        >
          {label}
        </span>
        <span
          className="grid size-7 place-items-center rounded-full"
          style={{
            background: `linear-gradient(145deg, color-mix(in srgb, ${tone} 82%, #ffffff) 0%, ${tone} 55%, color-mix(in srgb, ${tone} 76%, #000000) 100%)`,
            color: toneInk("#f6f3ec"),
            boxShadow: `0 6px 14px -6px ${tone}, inset 0 1px 0 rgba(255, 255, 255, 0.35)`,
          }}
        >
          <Icon className="size-3.5" strokeWidth={1.75} />
        </span>
      </span>
      <span className="mt-auto pt-3 font-display text-3xl leading-none tabular-nums">{value}</span>
      <span className="mt-2 truncate text-xs text-muted">{hint}</span>
    </RippleButton>
  );
}

function SettingFold({ title, icon, open, onToggle, children }: { title: string; icon: ReactNode; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-panel">
      <button type="button" aria-expanded={open} onClick={onToggle} className="press flex w-full items-center gap-3 px-4 py-3.5 text-left">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">{icon}</span>
        <span className="min-w-0 flex-1 text-[15px] font-medium">{title}</span>
        <ChevronDown className={`size-4 shrink-0 text-muted transition-transform ${open ? "" : "-rotate-90"}`} strokeWidth={1.75} />
      </button>
      {open ? <div className="px-4 pb-4">{children}</div> : null}
    </section>
  );
}

/* Statistics desk, designer's pass (1.0.13): the desk read oversized, so its
   scale was refined in place — cards p-5 → p-4, the ring 112 → 96px with a
   slimmer 12-unit stroke (its dash geometry is untouched: radius 42, turn
   264, so ring-grow settles on the same arcs), lead figures 2.6rem → 4xl,
   Exact tiles 2xl → xl, the Performance stage h-40/h-24 → h-36/h-20, fold
   heads text-lg → text-base. Nothing moved house: same rounded-3xl cards,
   same tones, same words, same numbers — only quieter. Arrival completes
   Faro's register where it was missing: the desk itself rises like a card
   (.piece), an opened fold's body rises (.row-in), and the Columns and Ads
   rows rise with the same stagger SalesBoard rows already used; bars, columns
   and ring arcs kept their 1.0.6 grows and nothing new counts or fades. */
function StatFold({ title, open, pinned, onToggle, onPin, line, children, shot, lang = "en" }: { title: string; open: boolean; pinned: boolean; onToggle: () => void; onPin: () => void; line?: string; children: ReactNode; shot?: string; lang?: Lang }) {
  return (
    <section data-shot={shot} className="rounded-3xl border border-line bg-panel">
      <div className="flex items-center gap-1 pr-2">
        <button type="button" aria-expanded={open} onClick={onToggle} className="press flex min-w-0 flex-1 items-center gap-2 px-4 py-2.5 text-left">
          <ChevronDown className={`size-4 shrink-0 self-center text-muted transition-transform ${open ? "" : "-rotate-90"}`} strokeWidth={1.75} />
          <span className="min-w-0 flex-1">
            <span className="block font-display text-base leading-tight">{title}</span>
            {!open && line ? <span className="mt-0.5 block text-xs leading-snug text-muted">{line}</span> : null}
          </span>
        </button>
        <button type="button" aria-label={pinned ? tx(lang, "stats.unpin") : tx(lang, "stats.pinOpen")} aria-pressed={pinned} onClick={onPin} className={`press grid size-8 shrink-0 place-items-center self-center rounded-full ${pinned ? "text-accent" : "text-muted"}`}>
          <Pin className="size-4" strokeWidth={1.75} fill={pinned ? "currentColor" : "none"} />
        </button>
      </div>
      {open ? <div className="row-in px-4 pb-3">{line ? <p className="mb-3 text-sm leading-relaxed text-muted">{line}</p> : null}{children}</div> : null}
    </section>
  );
}

function Exact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-canvas px-3 py-2.5">
      <p className="text-[10px] font-medium tracking-widest text-faint uppercase">{label}</p>
      <p className="mt-1 font-display text-xl leading-none tabular-nums">{value}</p>
    </div>
  );
}

/* The two lead figures settle (1.0.6): on first view the number climbs from
   zero to its exact cents over 700ms of the house ease, and the final frame
   hands back the caller's own string — so the settled text is byte-for-byte
   what the static figure always showed, never a re-format of it. Zero never
   climbs (an empty floor rests at $0.00, no pointless count-up), reduced
   motion never climbs, and a later data change snaps to the new value
   instead of replaying. Presentation only: the value itself is untouched. */
function useCountUp(cents: number | undefined, finalText: string) {
  const [text, setText] = useState(finalText);
  const first = useRef(true);
  useEffect(() => {
    if (!first.current) {
      setText(finalText);
      return;
    }
    first.current = false;
    if (cents == null || cents === 0) {
      setText(finalText);
      return;
    }
    if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setText(finalText);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 700);
      if (t >= 1) {
        setText(finalText);
        return;
      }
      const eased = 1 - Math.pow(1 - t, 3);
      setText(money(Math.round(cents * eased)));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cents, finalText]);
  return text;
}

/* Faro's figure treatment: the two numbers a fold turns on get the big serif,
   so the eye lands on them before the supporting grid. Same values, new rank. */
function Figure({ label, value, negative, cents }: { label: string; value: string; negative?: boolean; cents?: number }) {
  const shown = useCountUp(cents, value);
  return (
    <div className="col-span-2 rounded-2xl border border-line bg-canvas px-4 py-3">
      <p className="text-[10px] font-medium tracking-widest text-faint uppercase">{label}</p>
      <p className={`mt-1.5 font-display text-4xl leading-none tracking-tight tabular-nums ${negative ? "text-danger" : ""}`}>{shown}</p>
    </div>
  );
}

function Stat({ label, value, pressed, onClick }: { label: string; value: string; pressed?: boolean; onClick?: () => void }) {
  const className = `rounded-2xl border px-3 py-3 text-left ${pressed ? "border-accent bg-accent-soft" : "border-line bg-panel"} ${onClick ? "press w-full" : ""}`;
  const body = (
    <>
      <p className="text-xs text-faint">{label}</p>
      <p className="mt-1 font-display text-xl tabular-nums">{value}</p>
    </>
  );
  if (!onClick) return <div className={className}>{body}</div>;
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} className={className}>
      {body}
    </button>
  );
}

function Performance({ pieces, focus, lang = "en" }: { pieces: Piece[]; focus?: "revenue" | "profit"; lang?: Lang }) {
  const [grain, setGrain] = useState<Grain>("month");
  const rows = periodsOf(pieces, grain, lang);
  const peak = Math.max(1, ...rows.flatMap((row) => [Math.max(0, row.revenue), Math.max(0, row.profit)]));
  const shown = (row: { revenue: number; profit: number }) => (focus === "revenue" ? [["In", row.revenue]] : focus === "profit" ? [["Left", row.profit]] : [["In", row.revenue], ["Left", row.profit]]) as [string, number][];
  return (
    <div className="rounded-3xl border border-line bg-panel p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium tracking-wide text-faint uppercase">{focus === "revenue" ? tx(lang, "floor.revenue") : focus === "profit" ? tx(lang, "floor.profit") : tx(lang, "stats.performance")}</p>
        <div className="grid w-44 grid-cols-3 gap-1">
          {(["week", "month", "year"] as const).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={grain === id}
              onClick={() => setGrain(id)}
              className={`press h-8 rounded-full text-xs ${grain === id ? "bg-accent text-accent-ink" : "text-muted"}`}
            >
              {tx(lang, id === "week" ? "stats.grainWeek" : id === "month" ? "stats.grainMonth" : "stats.grainYear")}
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? <p className="mt-4 text-sm text-muted">{tx(lang, "stats.noDatedSales")}</p> : (
        <>
          {focus ? null : (
            <div className="mt-3 flex gap-4 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: litTone("#b08a3e") }} /> {tx(lang, "board.in")}</span>
              <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: litTone("#5f8f72") }} /> {tx(lang, "board.left")}</span>
            </div>
          )}
          <div className="mt-3 overflow-x-auto">
            <div className="flex h-36 items-end gap-3" style={{ minWidth: rows.length > 5 ? rows.length * 56 : "100%" }}>
              {rows.map((row, index) => {
                const series = shown(row);
                const headline = series[series.length - 1]?.[1] ?? 0;
                return (
                  <div key={row.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                    <span className={`text-[10px] tabular-nums ${headline < 0 ? "text-danger" : "text-muted"}`}>{headline < 0 ? "−" : ""}{shortMoney(headline)}</span>
                    <div className="mt-1 flex h-20 w-full items-end justify-center gap-1">
                      {series.map(([label, amount]) => (
                        <div key={label} className="flex h-full w-4 flex-col justify-end overflow-hidden rounded-md bg-panel-2">
                          <div
                            className="col-fill w-full rounded-md"
                            style={{
                              height: `${Math.max(amount > 0 ? 8 : 0, Math.round((Math.max(0, amount) / peak) * 100))}%`,
                              background: label === "Left" ? litTone("#5f8f72") : litTone("#b08a3e"),
                              animationDelay: `${Math.min(index * 35, 210)}ms`,
                            }}
                          />
                        </div>
                      ))}
                    </div>
                    <span className="mt-1.5 w-full truncate text-center text-[10px] text-muted">{row.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function LatestSales({ pieces, onOpen, lang = "en" }: { pieces: Piece[]; onOpen: (piece: Piece) => void; lang?: Lang }) {
  const latest = pieces.filter(isSale).slice().sort((a, b) => (b.soldOn || "").localeCompare(a.soldOn || "")).slice(0, 6);
  if (!latest.length) return <p className="text-sm text-muted">{tx(lang, "stats.noSalesYet")}</p>;
  return (
    <ul className="space-y-2">
      {latest.map((piece) => {
        const profit = profitOf(piece)?.profit ?? null;
        return (
          <li key={piece.id}>
            <button type="button" onClick={() => onOpen(piece)} className="press flex w-full items-center justify-between gap-3 rounded-2xl border border-line bg-panel px-4 py-3 text-left">
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{piece.name}</span>
                <span className="block text-xs text-muted">{piece.soldOn ?? tx(lang, "stats.noDate")}{piece.usSize ? ` · US ${halfSize(piece.usSize)}` : ""}</span>
              </span>
              <span className="shrink-0 text-right text-sm tabular-nums">
                <span className="block">{piece.saleCents == null ? tx(lang, "stats.noPrice") : money(piece.saleCents)}</span>
                <span className={`block text-xs ${profit != null && profit < 0 ? "text-danger" : "text-muted"}`}>{profit == null ? "—" : `${profit >= 0 ? "+" : "−"}${money(Math.abs(profit))}`}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Swap<T extends string>({
  value,
  onChange,
  options,
  className = "",
  fill = false,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { id: T; label: string }[];
  className?: string;
  fill?: boolean;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ x: 0, w: 0, ready: false });

  useLayoutEffect(() => {
    const root = row.current;
    const button = root?.querySelector<HTMLButtonElement>(`[data-id="${value}"]`);
    if (!root || !button) return;
    setBox({ x: button.offsetLeft, w: button.offsetWidth, ready: true });
  }, [value, options]);

  return (
    <div ref={row} className={`relative flex gap-1 overflow-x-auto rounded-full bg-panel-2 p-1 ${className}`}>
      <span
        aria-hidden
        className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-full bg-panel"
        style={{
          width: box.w,
          transform: `translateX(${box.x}px)`,
          transition: box.ready ? "transform 250ms cubic-bezier(0.22, 1, 0.36, 1), width 250ms cubic-bezier(0.22, 1, 0.36, 1)" : "none",
        }}
      />
      {options.map((option) => (
        <RippleButton
          key={option.id}
          data-id={option.id}
          nav={option.id}
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={`press z-10 h-9 rounded-full px-3 text-sm ${fill ? "flex-1" : "shrink-0"} ${value === option.id ? "text-ink" : "text-muted"}`}
        >
          {option.label}
        </RippleButton>
      ))}
    </div>
  );
}

// 1.10.0: memoized, with piece-taking handlers — the House passes four stable
// callbacks instead of four fresh closures per card per render, so a view
// switch (or any unrelated re-render) no longer re-renders every mounted card.
const PieceCard = memo(function PieceCard({
  piece,
  layout,
  iconic = false,
  onOpen,
  onStatus,
  onDelete,
  onProblem,
  lang = "en",
}: {
  piece: Piece;
  layout: Layout;
  iconic?: boolean;
  onOpen: (piece: Piece) => void;
  onStatus: (piece: Piece, status: Status) => void;
  onDelete: (piece: Piece) => void;
  onProblem: (piece: Piece, problem: string) => void;
  lang?: Lang;
}) {
  const [flags, setFlags] = useState(false);
  const held = daysHeld(piece.receivedOn, piece.soldOn);
  const problem = PROBLEMS.find((item) => item.id === piece.problem);
  const Portrait = typeIcon(piece);
  const profit = unitProfitCents(piece);
  const actions: { key: string; label: string; icon: typeof Check; onClick: () => void; tone?: "accent" | "danger" }[] = [
    { key: "sold", label: tx(lang, "status.sold"), icon: BadgeCheck, onClick: () => onStatus(piece, "sold"), tone: piece.status === "sold" ? "accent" : undefined },
    { key: "incoming", label: tx(lang, "ask.wordComing"), icon: Truck, onClick: () => onStatus(piece, "incoming"), tone: piece.status === "incoming" ? "accent" : undefined },
    { key: "problem", label: tx(lang, "card.problem"), icon: CircleAlert, onClick: () => setFlags((open) => !open), tone: piece.problem ? "danger" : undefined },
    { key: "delete", label: tx(lang, "common.delete"), icon: Trash2, onClick: () => onDelete(piece), tone: "danger" },
  ];
  const sizeLine = [piece.sizeLabel ? `${piece.sizeSystem} ${piece.sizeLabel}` : "", piece.usSize ? `US ${halfSize(piece.usSize)}` : ""].filter(Boolean).join(" · ");
  const frame = !iconic && piece.photo ? (
    <img src={piece.photo} alt="" className="size-full object-cover" />
  ) : (
    <Portrait className={layout === "g4" ? "size-4" : "size-6"} strokeWidth={1.5} />
  );

  if (layout === "medium") {
    return (
      <li>
        <button type="button" onClick={() => onOpen(piece)} className="framed press flex w-full items-center gap-3 rounded-3xl bg-panel p-3 text-left">
          <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-2xl bg-canvas text-muted">{frame}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-display text-lg leading-tight">{piece.name}</span>
            <span className="mt-0.5 block truncate text-xs text-muted">{sizeLine || piece.category || tx(lang, "card.pieceCap")}</span>
            <span className="mt-2 flex items-baseline justify-between gap-2 text-xs tabular-nums">
              <span>{money(piece.costCents)}</span>
              <span className="font-medium">{money(piece.askCents)}</span>
              <span className="text-muted">{held == null ? "—" : `${held}d`}</span>
            </span>
          </span>
        </button>
      </li>
    );
  }

  if (layout === "list") {
    return (
      <li>
        <button type="button" onClick={() => onOpen(piece)} className="framed press flex w-full items-center gap-3 rounded-2xl bg-panel px-3 py-2 text-left">
          <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-canvas text-muted">{frame}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{piece.name}</span>
            <span className="block truncate text-xs text-muted">{sizeLine || piece.category || tx(lang, "card.pieceCap")}</span>
          </span>
          <span className="shrink-0 text-right">
            <span className="block font-display text-base tabular-nums">{money(piece.askCents)}</span>
            <span className="block text-[11px] text-muted">{held == null ? tx(lang, `status.${piece.status}` as StrKey) : `${held}d`}</span>
          </span>
        </button>
      </li>
    );
  }

  if (layout !== "card") {
    const dense = layout === "g4" || layout === "g3";
    return (
      <li>
        <button type="button" onClick={() => onOpen(piece)} className="framed press block w-full overflow-hidden rounded-2xl bg-panel text-left">
          <span className="grid aspect-square place-items-center overflow-hidden bg-canvas text-muted">{frame}</span>
          <span className={`block min-w-0 ${dense ? "p-1.5" : "p-2.5"}`}>
            <span className={`block truncate font-medium ${layout === "g4" ? "text-[11px] leading-tight" : "text-sm"}`}>{piece.name}</span>
            {layout === "g2" ? <span className="block truncate text-[11px] text-muted">{sizeLine || piece.category || tx(lang, "card.pieceCap")}</span> : null}
            <span className={`mt-0.5 block truncate font-display tabular-nums ${layout === "g4" ? "text-[11px]" : "text-sm"}`}>{money(piece.askCents)}</span>
          </span>
        </button>
      </li>
    );
  }

  return (
    <li className="piece framed overflow-hidden rounded-3xl bg-panel">
      <div className="flex items-start gap-3 p-3.5">
        <button type="button" onClick={() => onOpen(piece)} className="relative grid size-[4.75rem] shrink-0 place-items-center overflow-hidden rounded-[1.25rem] bg-canvas text-muted">
          {piece.photo ? <img src={piece.photo} alt="" className="size-full object-cover" /> : <Portrait className="size-6" strokeWidth={1.5} />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <button type="button" className="min-w-0 text-left" onClick={() => onOpen(piece)}>
              <p className="truncate font-display text-xl leading-tight">{piece.name}</p>
              <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted">
                <span>{piece.category || tx(lang, "card.pieceCap")}</span>
                {piece.place === "home" ? <HomeIcon className="size-3.5" strokeWidth={1.75} /> : null}
                {piece.place === "car" ? <Car className="size-3.5" strokeWidth={1.75} /> : null}
              </p>
            </button>
            {piece.status === "available" ? (
              <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-accent px-3 text-sm font-medium text-accent-ink">
                <Check className="size-3.5" strokeWidth={2.25} />
                {tx(lang, "status.available")}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onStatus(piece, "available")}
                className="press inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-accent bg-accent px-3 text-sm font-medium text-accent-ink"
              >
                <Check className="size-3.5" strokeWidth={2.25} />
                {tx(lang, "status.available")}
              </button>
            )}
          </div>
          <p className="mt-2 text-sm tabular-nums">
            {[piece.sizeLabel ? `${piece.sizeSystem} ${piece.sizeLabel}` : "", piece.usSize ? `US ${halfSize(piece.usSize)}` : ""].filter(Boolean).join(" · ") || tx(lang, "stats.noSize")}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 px-3.5">
        <figure className="rounded-2xl bg-canvas px-3 py-2.5">
          <figcaption className="text-[10px] tracking-wide text-faint uppercase">{tx(lang, "card.cost")}</figcaption>
          <p className="mt-0.5 font-display text-lg tabular-nums">{money(piece.costCents)}</p>
        </figure>
        <figure className="rounded-2xl bg-canvas px-3 py-2.5">
          <figcaption className="text-[10px] tracking-wide text-faint uppercase">{tx(lang, "card.asking")}</figcaption>
          <p className="mt-0.5 font-display text-lg tabular-nums">{money(piece.askCents)}</p>
        </figure>
        <figure className="rounded-2xl bg-canvas px-3 py-2.5">
          <figcaption className="flex items-center gap-1 text-[10px] tracking-wide text-faint uppercase">
            <Clock className="size-3" strokeWidth={1.75} />
            {tx(lang, "card.days")}
          </figcaption>
          <p className="mt-0.5 font-display text-lg tabular-nums">{held == null ? "—" : held}</p>
        </figure>
      </div>
      {profit != null || piece.notes || problem || (isSale(piece) && piece.saleCents == null) ? (
        <p className="mt-2 px-3.5 text-sm text-muted">
          {piece.saleCents != null ? `${tx(lang, "card.soldPart", { amount: money(piece.saleCents) })} · ${profit != null && profit >= 0 ? "+" : "−"}${money(Math.abs(profit ?? 0))}` : ""}
          {isSale(piece) && piece.saleCents == null ? tx(lang, "card.noSalePrice") : ""}
          {problem ? <span className="text-danger">{piece.saleCents != null || (isSale(piece) && piece.saleCents == null) ? " · " : ""}{tx(lang, `problem.${problem.id}` as StrKey)}</span> : null}
          {piece.notes ? ` · ${piece.notes}` : ""}
        </p>
      ) : null}
      <div className="mt-3 grid grid-cols-4 border-t border-line">
        {actions.map((action) => {
          const Icon = action.icon;
          const plate = action.tone === "accent" ? "bg-accent text-accent-ink" : action.tone === "danger" ? "border border-danger/40 text-danger" : "border border-line text-ink";
          const labelTone = action.tone === "danger" ? "text-danger" : "text-ink";
          return (
            <button key={action.key} type="button" onClick={action.onClick} className="press flex flex-col items-center gap-1.5 py-3">
              <span className={`grid size-9 place-items-center rounded-full ${plate}`}>
                <Icon className="size-4" strokeWidth={1.75} />
              </span>
              <span className={`text-[11px] leading-none font-medium ${labelTone}`}>{action.label}</span>
            </button>
          );
        })}
      </div>
      {flags ? (
        <div className="flex flex-wrap gap-2 px-3.5 pb-3.5">
          {PROBLEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={piece.problem === item.id}
              className={`press h-9 rounded-full border px-3 text-sm ${piece.problem === item.id ? "border-danger text-danger" : "border-line"}`}
              onClick={() => onProblem(piece, piece.problem === item.id ? "" : item.id)}
            >
              {tx(lang, `problem.${item.id}` as StrKey)}
            </button>
          ))}
        </div>
      ) : null}
    </li>
  );
});

function adSpan(ad: Ad) {
  if (!ad.startedOn) return null;
  return daysHeld(ad.startedOn, ad.endedOn || todayISO());
}

function soldInWindow(ad: Ad, pieces: Piece[]) {
  if (!ad.startedOn) return false;
  const end = ad.endedOn || "9999-12-31";
  return pieces.some((piece) => piece.name.trim().toLowerCase() === ad.product.trim().toLowerCase() && !!piece.soldOn && piece.soldOn >= (ad.startedOn ?? "") && piece.soldOn <= end && (piece.status === "sold" || piece.wasSold));
}

function AdBoard({ ads, pieces, bare, lang = "en" }: { ads: Ad[]; pieces: Piece[]; bare?: boolean; lang?: Lang }) {
  const spent = ads.reduce((sum, ad) => sum + ad.spentCents, 0);
  const worked = ads.filter((ad) => ad.worked === "yes").length;
  const missed = ads.filter((ad) => ad.worked === "no").length;
  const days = ads.map(adSpan).filter((value): value is number => value != null);
  const average = days.length ? Math.round(days.reduce((sum, value) => sum + value, 0) / days.length) : null;
  return (
    <div className={bare ? "" : "rounded-3xl border border-line bg-panel p-4"}>
      {bare ? null : <p className="text-xs font-medium tracking-wide text-faint uppercase">{tx(lang, "ads.title")}</p>}
      {ads.length === 0 ? <p className="text-sm text-muted">{tx(lang, "ads.noneBoard")}</p> : (
        <>
          <p className={`${bare ? "" : "mt-2 "}font-display text-3xl tabular-nums`}>{money(spent)}</p>
          <p className="mt-1 text-sm text-muted">{tx(lang, "ads.summary", { worked, missed, tail: average == null ? tx(lang, "ads.noDates") : tx(lang, "ads.tailAvg", { d: average }) })}</p>
          <ul className="mt-3 space-y-2.5">
            {ads.map((ad, index) => {
              const span = adSpan(ad);
              return (
                <li key={ad.id} className="row-in flex items-baseline justify-between gap-3 text-sm" style={{ animationDelay: `${Math.min(index * 45, 270)}ms` }}>
                  <span className="min-w-0">
                    <span className="block">{ad.product}</span>
                    <span className="block text-xs text-muted">{span == null ? tx(lang, "ads.noDatesCap") : `${span}d`} · {ad.worked === "yes" ? tx(lang, "ads.worked") : ad.worked === "no" ? tx(lang, "ads.didNot") : tx(lang, "ads.running")} · {soldInWindow(ad, pieces) ? tx(lang, "ads.saleLanded") : tx(lang, "ads.noSale")}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">{money(ad.spentCents)}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

function AdsWidget({ ads, pieces, onChange, lang = "en" }: { ads: Ad[]; pieces: Piece[]; onChange: (ads: Ad[]) => void; lang?: Lang }) {
  const tone = litTone("#7d5a86");
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState("new");
  const [product, setProduct] = useState("");
  const [amount, setAmount] = useState("");
  const [startedOn, setStartedOn] = useState(todayISO());
  const [endedOn, setEndedOn] = useState("");
  const [worked, setWorked] = useState<Ad["worked"]>("running");
  const spent = ads.reduce((sum, ad) => sum + ad.spentCents, 0);
  const running = ads.filter((ad) => ad.worked === "running");
  const available = [...new Set(pieces.filter((piece) => piece.status === "available").map((piece) => piece.name.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const choices = product && !available.includes(product) ? [product, ...available] : available;
  const draft: Ad = { id: pick, product, spentCents: dollarsToCents(amount), startedOn: startedOn || null, endedOn: endedOn || null, worked };
  const days = adSpan(draft);
  const landed = soldInWindow(draft, pieces);
  const hint = ads.length === 0 ? tx(lang, "ads.hintNone") : running.length === 1 ? tx(lang, "ads.hintRunning", { product: running[0].product }) : tx(lang, "ads.hintMany", { running: running.length, total: ads.length });
  const field = "h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm outline-none focus:border-accent";

  function load(ad: Ad | null) {
    setPick(ad?.id ?? "new");
    setProduct(ad?.product ?? "");
    setAmount(ad ? (ad.spentCents / 100).toFixed(2) : "");
    setStartedOn(ad?.startedOn ?? todayISO());
    setEndedOn(ad?.endedOn ?? "");
    setWorked(ad?.worked ?? "running");
  }

  return (
    <div className="mt-3">
      <RippleButton
        ink={tone}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="press flex w-full items-center gap-3 rounded-2xl border px-3 py-3 text-left"
        style={{
          background: `linear-gradient(100deg, color-mix(in srgb, ${tone} ${open ? 40 : 30}%, var(--v-panel)) 0%, color-mix(in srgb, ${tone} ${open ? 22 : 13}%, var(--v-panel)) 55%, var(--v-panel) 135%)`,
          borderColor: open ? tone : `color-mix(in srgb, ${tone} 55%, transparent)`,
          boxShadow: `${open ? `inset 0 0 0 1.5px ${tone}, ` : ""}inset 0 1px 0 rgba(255, 255, 255, 0.07), 0 12px 24px -14px ${tone}`,
        }}
      >
        <span
          className="grid size-9 shrink-0 place-items-center rounded-full"
          style={{
            background: `linear-gradient(145deg, color-mix(in srgb, ${tone} 82%, #ffffff) 0%, ${tone} 55%, color-mix(in srgb, ${tone} 76%, #000000) 100%)`,
            color: toneInk("#f6f3ec"),
            boxShadow: `0 6px 14px -6px ${tone}, inset 0 1px 0 rgba(255, 255, 255, 0.35)`,
          }}
        >
          <Megaphone className="size-4" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1">
          <span
            className="block text-[11px] font-semibold tracking-[0.14em] uppercase"
            style={{ color: `color-mix(in srgb, ${tone} 72%, var(--v-ink))` }}
          >
            {tx(lang, "ads.title")}
          </span>
          <span className="block truncate font-display text-2xl leading-none tabular-nums">{money(spent)}</span>
          <span className="mt-1 block truncate text-[11px] text-muted">{hint}</span>
        </span>
        <ChevronDown className={`size-4 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} strokeWidth={1.75} />
      </RippleButton>
      {open ? (
        <div className="mt-2 rounded-2xl border border-line bg-panel p-3">
          {ads.length ? (
            <div className="mb-3 flex gap-1.5 overflow-x-auto">
              <RippleButton ink={tone} onClick={() => load(null)} className={`press h-8 shrink-0 rounded-full border px-3 text-xs ${pick === "new" ? "text-[#f6f3ec]" : "border-line text-muted"}`} style={pick === "new" ? { background: tone, borderColor: tone } : undefined}>{tx(lang, "ads.new")}</RippleButton>
              {ads.map((ad) => (
                <RippleButton key={ad.id} ink={tone} onClick={() => load(ad)} className={`press h-8 max-w-40 shrink-0 truncate rounded-full border px-3 text-xs ${pick === ad.id ? "text-[#f6f3ec]" : "border-line"}`} style={pick === ad.id ? { background: tone, borderColor: tone } : undefined}>
                  {ad.product}
                </RippleButton>
              ))}
            </div>
          ) : null}
          {choices.length === 0 ? <p className="text-sm text-muted">{tx(lang, "ads.nothingAvailable")}</p> : (
            <>
              <div className="space-y-1.5">
                <p className="px-1 text-[11px] tracking-[0.14em] text-faint uppercase">{tx(lang, "status.available")}</p>
                {choices.map((name) => {
                  const on = product === name;
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setProduct(name)}
                      className={`press flex h-11 w-full items-center justify-between gap-3 rounded-xl border px-3 text-left text-sm ${on ? "" : "border-line"}`}
                      style={on ? { borderColor: tone, background: `color-mix(in srgb, ${tone} 16%, var(--v-panel))` } : undefined}
                    >
                      <span className="truncate">{name}</span>
                      {on ? <Check className="size-4 shrink-0" style={{ color: tone }} strokeWidth={1.75} /> : <span className="size-4 shrink-0 rounded-full border border-line" />}
                    </button>
                  );
                })}
              </div>
              <input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder={tx(lang, "ads.paid")} className={`${field} mt-2`} />
              <div className="mt-2 grid grid-cols-2 gap-2">
                <input type="date" value={startedOn} onChange={(event) => setStartedOn(event.target.value)} aria-label={tx(lang, "ads.started")} className={field} />
                <input type="date" value={endedOn} onChange={(event) => setEndedOn(event.target.value)} aria-label={tx(lang, "ads.ended")} className={field} />
              </div>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {([
                  ["running", tx(lang, "ads.running")],
                  ["yes", tx(lang, "ads.worked")],
                  ["no", tx(lang, "ads.didNot")],
                ] as const).map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={worked === id} onClick={() => setWorked(id)} className={`press h-9 rounded-full border text-xs ${worked === id ? "text-[#f6f3ec]" : "border-line text-muted"}`} style={worked === id ? { background: tone, borderColor: tone } : undefined}>
                    {label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">{days == null ? tx(lang, "ads.addStart") : `${days} ${days === 1 ? tx(lang, "common.day") : tx(lang, "common.days")}`} · {product ? (landed ? tx(lang, "ads.landedLine") : tx(lang, "ads.noSaleLine")) : tx(lang, "ads.chooseProduct")}</p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  className="press h-9 rounded-full px-4 text-sm font-medium text-[#f6f3ec] disabled:opacity-40"
                  style={{ background: tone }}
                  disabled={!product.trim()}
                  onClick={() => {
                    const known = new Set(ads.map((ad) => ad.id));
                    void saveAd({ data: { id: pick === "new" ? undefined : pick, product: product.trim(), spentCents: dollarsToCents(amount), startedOn: startedOn || null, endedOn: endedOn || null, worked } }).then((next) => {
                      onChange(next);
                      const made = pick === "new" ? next.find((ad) => !known.has(ad.id)) : next.find((ad) => ad.id === pick);
                      if (made) load(made);
                    });
                  }}
                >
                  {pick === "new" ? tx(lang, "common.add") : tx(lang, "common.save")}
                </button>
                {pick !== "new" ? (
                  <button type="button" className="press h-9 rounded-full border border-line px-4 text-sm text-muted" onClick={() => void deleteAd({ data: pick }).then((next) => { onChange(next); load(null); })}>
                    {tx(lang, "common.remove")}
                  </button>
                ) : null}
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

function Overlay({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <div className="veil-in fixed inset-0 z-30 grid place-items-end bg-black/50 p-3 sm:place-items-center" onClick={onClose}>
      <div className="sheet-in max-h-[90dvh] w-full max-w-lg overflow-auto rounded-3xl border border-line bg-canvas p-5" onClick={(event) => event.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

function Editor({ initial, known = [], focus = null, onClose, onSave, onImport, onTray, lang = "en" }: { initial: PieceInput; known?: Piece[]; focus?: AdviceFocus | null; onClose: () => void; onSave: (input: PieceInput) => void; onImport?: (rows: PieceInput[]) => Promise<number>; onTray?: (payload: TrayPayload) => Promise<{ added: number; updated: number }>; lang?: Lang }) {
  const [draft, setDraft] = useState(initial);
  const [batch, setBatch] = useState(false);
  const [convertNote, setConvertNote] = useState("");
  const [discardAsk, setDiscardAsk] = useState(false);
  const [trayDirty, setTrayDirty] = useState(false);
  const set = (patch: Partial<PieceInput>) => setDraft((current) => ({ ...current, ...patch }));
  // Closing with unsaved edits asks first; closing clean stays one tap (button audit V-3).
  // 1.8.0: the guard covers the batch tray too — it holds the largest unsaved text in
  // the app, and a veil tap used to abandon a reviewed batch without a word (G-6).
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const tryClose = () => {
    if (batch ? trayDirty : dirty) setDiscardAsk(true);
    else onClose();
  };
  useEffect(() => {
    if (!focus) return;
    const node = document.getElementById(`editor-${focus}`);
    node?.scrollIntoView({ block: "center" });
    const input = node?.querySelector("input, select, textarea");
    if (input instanceof HTMLElement) input.focus();
  }, [focus]);
  const control = "h-11 w-full rounded-xl border border-line bg-panel px-3 outline-none focus:border-accent";
  return (
    <>
    <Overlay onClose={tryClose}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <p className="font-display text-3xl">{batch ? tx(lang, "editor.addBatch") : draft.id ? tx(lang, "editor.editPiece") : tx(lang, "editor.addPiece")}</p>
        </div>
        {onImport || onTray ? (
          <button
            type="button"
            aria-label={batch ? tx(lang, "editor.addOne") : tx(lang, "editor.addBatch")}
            aria-pressed={batch}
            onClick={() => setBatch((open) => !open)}
            className={`press grid size-11 shrink-0 place-items-center rounded-full border ${batch ? "border-accent bg-accent text-accent-ink" : "border-line"}`}
          >
            <ClipboardPaste className="size-5" strokeWidth={1.75} />
          </button>
        ) : null}
      </div>
      {batch && onTray ? (
        <TrayImport lang={lang} pieces={known} onApply={onTray} onImportCsv={onImport} onClose={onClose} onDirtyChange={setTrayDirty} />
      ) : (
      <form
        className="mt-4 grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(draft);
        }}
      >
        <Field label={tx(lang, "editor.name")}>
          <input required value={draft.name} onChange={(event) => set({ name: event.target.value })} className={control} />
        </Field>
        <div id="editor-photo">
          <Field label={tx(lang, "editor.photo")}>
            <div className="flex items-center gap-3">
              {draft.photo ? <img src={draft.photo} alt="" className="size-16 rounded-xl object-cover" /> : <span className="grid size-16 place-items-center rounded-xl border border-dashed border-line"><ImagePlus className="size-5" strokeWidth={1.75} /></span>}
              <label className="press inline-flex h-11 cursor-pointer items-center rounded-full border border-line px-4 text-sm">
                {draft.photo ? tx(lang, "editor.changePhoto") : tx(lang, "editor.addPhoto")}
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    void compressPhoto(file).then((photo) => { if (photo) set({ photo }); });
                  }}
                />
              </label>
            </div>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={tx(lang, "editor.category")}>
            <input value={draft.category} onChange={(event) => set({ category: event.target.value })} list="ventory-categories" className={control} />
            <datalist id="ventory-categories">
              {[...new Set(known.map((piece) => piece.category.trim()).filter(Boolean))].map((item) => <option key={item} value={item} />)}
            </datalist>
          </Field>
          <Field label={tx(lang, "editor.subcategory")}>
            <input value={draft.subcategory} onChange={(event) => set({ subcategory: event.target.value })} list="ventory-subs" placeholder="Chelsea, Combat" className={control} />
            <datalist id="ventory-subs">
              {[...new Set(known.filter((piece) => !draft.category || piece.category.trim().toLowerCase() === draft.category.trim().toLowerCase()).map((piece) => piece.subcategory.trim()).filter(Boolean))].map((item) => <option key={item} value={item} />)}
            </datalist>
          </Field>
        </div>
        <Field id="editor-brand" label={tx(lang, "editor.brand")}>
          <input value={draft.brand} onChange={(event) => set({ brand: event.target.value })} className={control} />
        </Field>
        <Field label={tx(lang, "editor.status")}>
          <select value={draft.status} onChange={(event) => set({ status: event.target.value as Status })} className={control}>
            {STATUSES.map((status) => (
              <option key={status} value={status}>{tx(lang, `status.${status}` as StrKey)}</option>
            ))}
            {draft.status === "kept" ? <option value="kept">{tx(lang, "status.kept")}</option> : null}
          </select>
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label={tx(lang, "editor.system")}>
            <input value={draft.sizeSystem} onChange={(event) => set({ sizeSystem: event.target.value })} className={control} />
          </Field>
          <Field id="editor-size" label={tx(lang, "editor.size")}>
            <input value={draft.sizeLabel} onChange={(event) => set({ sizeLabel: event.target.value })} className={control} />
          </Field>
          <Field label={tx(lang, "editor.fit")}>
            <select value={draft.fit} onChange={(event) => set({ fit: event.target.value })} className={control}>
              <option value="women">{tx(lang, "editor.women")}</option>
              <option value="men">{tx(lang, "editor.men")}</option>
              <option value="unisex">{tx(lang, "editor.unisex")}</option>
            </select>
          </Field>
        </div>
        <div>
          <button
            type="button"
            className="press h-11 w-full rounded-full border border-line text-sm"
            onClick={() => {
              const us = convertToUs(draft.sizeSystem, draft.sizeLabel, draft.fit);
              if (us) {
                set({ usSize: us });
                setConvertNote("");
              } else {
                // Say why, instead of silence (button audit V-2).
                setConvertNote(draft.sizeLabel.trim() ? tx(lang, "editor.noUsSize", { system: draft.sizeSystem, label: draft.sizeLabel }) : tx(lang, "editor.addSizeFirst"));
              }
            }}
          >
            {tx(lang, "editor.convert")} {draft.usSize ? `· ${draft.usSize}` : ""}
          </button>
          {convertNote ? <p className="mt-1.5 text-xs text-muted">{convertNote}</p> : null}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field id="editor-cost" label={tx(lang, "card.cost")}>
            <input inputMode="decimal" defaultValue={(draft.costCents / 100).toFixed(2)} onChange={(event) => set({ costCents: dollarsToCents(event.target.value) })} className={control} />
          </Field>
          <Field id="editor-ask" label={tx(lang, "card.asking")}>
            <input inputMode="decimal" defaultValue={(draft.askCents / 100).toFixed(2)} onChange={(event) => set({ askCents: dollarsToCents(event.target.value) })} className={control} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={tx(lang, "editor.rebate")}>
            <input inputMode="decimal" defaultValue={(draft.buyRebateCents / 100).toFixed(2)} onChange={(event) => set({ buyRebateCents: dollarsToCents(event.target.value) })} className={control} />
          </Field>
          <Field label={tx(lang, "editor.delivery")}>
            <input inputMode="decimal" defaultValue={(draft.deliveryCents / 100).toFixed(2)} onChange={(event) => set({ deliveryCents: dollarsToCents(event.target.value) })} className={control} />
          </Field>
        </div>
        <Field id="editor-source" label={tx(lang, "editor.boughtFrom")}>
          <input value={draft.source} onChange={(event) => set({ source: event.target.value })} placeholder="Shein, Temu, Amazon" className={control} />
        </Field>
        <div id="editor-place">
        <Field label={tx(lang, "editor.where")}>
          <div className="flex gap-2">
            {([
              ["home", tx(lang, "editor.home"), HomeIcon],
              ["car", tx(lang, "editor.car"), Car],
            ] as const).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                aria-pressed={draft.place === id}
                onClick={() => set({ place: draft.place === id ? "" : id })}
                className={`press inline-flex h-11 items-center gap-2 rounded-full border px-4 text-sm ${draft.place === id ? "border-accent bg-accent-soft" : "border-line"}`}
              >
                <Icon className="size-4" strokeWidth={1.75} />
                {label}
              </button>
            ))}
          </div>
        </Field>
        </div>
        <Field label={tx(lang, "card.problem")}>
          <div className="flex flex-wrap gap-2">
            {PROBLEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={draft.problem === item.id}
                onClick={() => set({ problem: draft.problem === item.id ? "" : item.id })}
                className={`press h-9 rounded-full border px-3 text-sm ${draft.problem === item.id ? "border-danger text-danger" : "border-line"}`}
              >
                {tx(lang, `problem.${item.id}` as StrKey)}
              </button>
            ))}
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id="editor-date" label={tx(lang, "editor.arrived")}>
            <input type="date" value={draft.receivedOn ?? ""} onChange={(event) => set({ receivedOn: event.target.value || null })} className={control} />
          </Field>
          <Field label={tx(lang, "editor.left")}>
            <input type="date" value={draft.soldOn ?? ""} onChange={(event) => set({ soldOn: event.target.value || null })} className={control} />
          </Field>
        </div>
        <div className="flex gap-2">
          <button type="submit" className="press h-11 rounded-full bg-accent px-5 text-sm font-medium text-accent-ink">{tx(lang, "common.save")}</button>
          <button type="button" className="press h-11 rounded-full border border-line px-5 text-sm" onClick={tryClose}>{tx(lang, "common.cancel")}</button>
        </div>
      </form>
      )}
    </Overlay>
    {discardAsk ? (
      <div className="veil-in fixed inset-0 z-40 grid place-items-center bg-black/50 p-3" onClick={() => setDiscardAsk(false)}>
        <div className="sheet-in w-full max-w-sm rounded-3xl border border-line bg-canvas p-5" onClick={(event) => event.stopPropagation()}>
          <p className="font-display text-2xl">{tx(lang, "editor.discardTitle")}</p>
          <p className="mt-2 text-sm text-muted">{tx(lang, "editor.discardBody")}</p>
          <div className="mt-5 flex gap-2">
            <button type="button" className="press h-11 rounded-full border border-danger px-4 text-sm font-medium text-danger" onClick={onClose}>{tx(lang, "editor.discard")}</button>
            <button type="button" className="press h-11 rounded-full bg-accent px-4 text-sm font-medium text-accent-ink" onClick={() => setDiscardAsk(false)}>{tx(lang, "editor.keepEditing")}</button>
          </div>
        </div>
      </div>
    ) : null}
    </>
  );
}

function Field({ label, children, id }: { label: string; children: ReactNode; id?: string }) {
  return (
    <label id={id} className="block text-sm">
      <span className="text-muted">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

function compressPhoto(file: File) {
  return new Promise<string>((resolve) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, 480 / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.72));
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve("");
    };
    image.src = url;
  });
}

/* ======================================================================
   Statistics desk (1.1.0) — the professional pass Oscar asked for: every
   fold now carries the chart its fact needs (a timeline for money over
   time, ranked bars for what earns, an age ramp for stock, a gauge for
   sell-through, a histogram for days to sell), read from one shared
   reading of the floor (lib/ventory/metrics.ts) that the PDF and the
   worksheet print too. The folds, pins and remembered open state are the
   1.0 desk's own; charts sit straight on their fold, never in a second
   frame; names are never cut. Motion: the house's from-only keyframes,
   nothing under reduced motion.
   ====================================================================== */
type FoldState = { openStats: string[]; pinnedStats: string[]; foldStat: (id: string) => void; pinStat: (id: string) => void; lang: Lang };

function DeskFold({ s, id, title, line, children }: { s: FoldState; id: string; title: string; line?: string; children: ReactNode }) {
  return (
    <StatFold lang={s.lang} shot={`stat-${id}`} title={title} line={line ? commas(line) : line} open={s.openStats.includes(id) || s.pinnedStats.includes(id)} pinned={s.pinnedStats.includes(id)} onToggle={() => s.foldStat(id)} onPin={() => s.pinStat(id)}>
      {children}
    </StatFold>
  );
}

function StatsDesk({
  pieces,
  ads,
  adsOn,
  lines,
  openStats,
  pinnedStats,
  foldStat,
  pinStat,
  lang = "en",
}: {
  pieces: Piece[];
  ads: Ad[];
  adsOn: boolean;
  lines: Record<string, string>;
  openStats: string[];
  pinnedStats: string[];
  foldStat: (id: string) => void;
  pinStat: (id: string) => void;
  lang?: Lang;
}) {
  const m = useMemo(() => measure(pieces, adsOn ? ads : [], { lang }), [pieces, ads, adsOn, lang]);
  const months = useMemo(() => series(m.sales, "month", { limit: 12, lang }), [m.sales, lang]);
  const week = useMemo(() => compare(m.sales, "week", undefined, lang), [m.sales, lang]);
  const month = useMemo(() => compare(m.sales, "month", undefined, lang), [m.sales, lang]);
  const [lens, setLens] = useState<"category" | "product" | "brand">("product");
  const stockUnits = m.units.onHand + m.units.incoming;
  const st = { openStats, pinnedStats, foldStat, pinStat, lang };
  const earnRows = (lens === "category" ? m.byCategory : lens === "brand" ? m.byBrand : m.byProduct)
    .filter((row) => row.soldUnits > 0)
    .map((row) => ({ label: row.label, value: row.profit, text: cash(row.profit), negative: row.profit < 0, sub: `${tx(lang, "stats.soldSub", { n: row.soldUnits })}${row.margin != null ? ` · ${pct(row.margin)}` : ""}` }));
  const brandsKnown = m.byBrand.some((row) => row.label !== tx(lang, "stats.noBrand"));
  const quick = m.byProduct.filter((row) => row.soldUnits >= 2 && row.avgDays != null).sort((a, b) => (a.avgDays ?? 0) - (b.avgDays ?? 0));
  const channels = m.byChannel.filter((row) => row.label !== tx(lang, "stats.notRecorded"));
  const clients = m.byClient.filter((row) => row.label !== tx(lang, "stats.notRecorded")).sort((a, b) => b.revenue - a.revenue || b.soldUnits - a.soldUnits);
  const sources = m.bySource.filter((row) => row.label !== tx(lang, "stats.notRecorded"));
  const hue = [TONES.amber, TONES.green, TONES.blue, TONES.copper, TONES.teal, TONES.plum];
  const best = m.byProduct.filter((row) => row.soldUnits > 0)[0];
  const oldest = m.aging.oldest[0];
  const late = m.aging.buckets.filter((b) => b.min > 90).reduce((sum, b) => sum + b.units, 0);
  const lateCost = m.aging.buckets.filter((b) => b.min > 90).reduce((sum, b) => sum + b.cost, 0);
  const sizeRows = m.bySize
    .slice()
    .sort((a, b) => b.soldUnits - a.soldUnits || b.stockUnits - a.stockUnits || a.label.localeCompare(b.label))
    .map((row) => ({ label: row.label, a: row.soldUnits, b: row.stockUnits, extra: row.sellThrough != null ? pct(row.sellThrough) : undefined }));
  const topSize = m.bySize.filter((row) => row.label !== tx(lang, "stats.noSize")).sort((a, b) => b.soldUnits - a.soldUnits)[0];

  return (
    <div className="piece mt-4 space-y-3">
      <section data-shot="stat-hero" className="advice-hero framed rounded-3xl bg-panel p-5">
        <Kicker>{tx(lang, "stats.heroKicker", { n: m.units.sold, word: tx(lang, m.units.sold === 1 ? "common.saleWordOne" : "common.saleWordOther") })}</Kicker>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="min-w-0">
            <p className="text-sm text-muted">{tx(lang, "board.leftAfterCost")}</p>
            <p className={`mt-1 font-display text-5xl leading-none tracking-tight tabular-nums ${m.profit < 0 ? "text-danger" : ""}`}>
              <Count value={m.profit} format={(n) => cash(Math.round(n))} final={cash(m.profit)} />
            </p>
          </div>
          <p className="pb-1 text-sm text-muted">
            <span className="tabular-nums text-ink">{cash(m.revenue)}</span>{tx(lang, "stats.cameInVerb")}<span className="tabular-nums text-ink">{pct(m.margin)}</span>{tx(lang, "stats.marginTail")}
          </p>
        </div>
        {months.length > 1 ? (
          <div className="mt-4">
            <Spark values={months.map((row) => row.profit)} />
            <div className="mt-1 flex justify-between text-[11px] text-faint">
              <span>{months[0].label}</span>
              <span>{tx(lang, "stats.sparkCaption")}</span>
              <span>{months[months.length - 1].label}</span>
            </div>
          </div>
        ) : null}
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-line pt-4 sm:grid-cols-4">
          {[
            { k: tx(lang, "stats.sellThrough"), v: pct(m.sellThrough), s: tx(lang, "stats.ofPieces", { sold: m.units.sold, total: m.units.sold + stockUnits }) },
            { k: tx(lang, "stats.daysToSell"), v: m.days.median == null ? "—" : `${m.days.median} d`, s: m.days.n ? tx(lang, "stats.medianOf", { n: m.days.n }) : tx(lang, "stats.noDatedSale") },
            { k: tx(lang, "stats.stockAtCost"), v: cash(m.stockCost, true), s: tx(lang, "stats.waiting", { n: stockUnits, word: tx(lang, stockUnits === 1 ? "common.piece" : "common.pieces") }) },
            { k: tx(lang, "stats.avgSale"), v: m.avgSale == null ? "—" : cash(m.avgSale), s: m.avgProfit == null ? tx(lang, "stats.noPricedSale") : tx(lang, "stats.leftEach", { x: cash(m.avgProfit) }) },
          ].map((item, index) => (
            <div key={item.k} className="row-in min-w-0" style={{ animationDelay: `${120 + index * 60}ms` }}>
              <dt className="text-[11px] font-medium tracking-[0.12em] whitespace-nowrap text-faint uppercase">{item.k}</dt>
              <dd className="mt-1 font-display text-2xl leading-none tabular-nums">{item.v}</dd>
              <dd className="mt-1 text-xs text-muted">{item.s}</dd>
            </div>
          ))}
        </dl>
      </section>

      <DeskFold s={st} id="time" title={tx(lang, "stats.foldTime")} line={lines.time}>
        <Trend lang={lang} sales={m.sales} />
      </DeskFold>

      <DeskFold s={st} id="earns" title={tx(lang, "stats.foldEarns")} line={best ? tx(lang, "stats.earnsLine", { label: best.label, amount: cash(best.profit), n: best.soldUnits, word: tx(lang, best.soldUnits === 1 ? "common.saleWordOne" : "common.saleWordOther") }) : tx(lang, "stats.earnsNone")}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">{tx(lang, "stats.earnsSub")}</p>
          <Segmented value={lens} onChange={setLens} label={tx(lang, "stats.rankBy")} options={[{ id: "product", label: tx(lang, "board.product") }, { id: "category", label: tx(lang, "stats.typeWord") }, { id: "brand", label: tx(lang, "editor.brand") }]} />
        </div>
        {lens === "brand" && !brandsKnown ? <p className="text-sm text-muted">{tx(lang, "stats.noBrandNote")}</p> : <Bars lang={lang} key={lens} rows={earnRows} empty={tx(lang, "stats.noRank")} />}
      </DeskFold>

      <DeskFold s={st} id="numbers" title={tx(lang, "stats.foldNumbers")} line={lines.numbers}>
        <dl className="grid gap-x-6 sm:grid-cols-2">
          {([
            ["taken", tx(lang, "stats.numTakenIn"), cash(m.revenue)],
            ["left", tx(lang, "board.leftAfterCost"), cash(m.profit)],
            ["costsales", tx(lang, "stats.numCostSales"), cash(m.costOfSales)],
            ["margin", tx(lang, "stats.numMargin"), pct(m.margin)],
            ["avgsale", tx(lang, "stats.avgSale"), m.avgSale == null ? "—" : cash(m.avgSale)],
            ["cuts", tx(lang, "stats.numPriceCuts"), cash(m.priceCuts)],
            ["sold", tx(lang, "stats.numPiecesSold"), String(m.units.sold)],
            ["unpriced", tx(lang, "stats.numUnpriced"), String(m.units.unpriced)],
            ["onhand", tx(lang, "floor.onHand"), String(m.units.onHand)],
            ["onway", tx(lang, "stats.numOnWay"), String(m.units.incoming)],
            ["tied", tx(lang, "stats.numTied"), cash(m.stockCost)],
            ["archive", tx(lang, "stats.numArchive"), String(m.units.archived)],
            ["avghold", tx(lang, "stats.numAvgHold"), m.days.avg == null ? "—" : `${m.days.avg} d`],
            ["longest", tx(lang, "stats.numLongest"), oldest ? `${oldest.days} d` : "—"],
            ["problems", tx(lang, "stats.numProblems"), String(m.units.problems)],
            ["kept", tx(lang, "stats.numKept"), String(m.units.kept)],
          ] as const).map(([rowId, label, value], index) => (
            <div key={rowId} className="row-in flex items-baseline justify-between gap-3 border-b border-line py-2" style={{ animationDelay: `${Math.min(index * 25, 300)}ms` }}>
              <dt className="min-w-0 text-sm text-muted">{label}</dt>
              <dd className={`shrink-0 font-display text-lg leading-none tabular-nums ${rowId === "left" && m.profit < 0 ? "text-danger" : ""}`}>{value}</dd>
            </div>
          ))}
        </dl>
      </DeskFold>

      <DeskFold s={st} id="stretch" title={tx(lang, "stats.foldStretch")} line={lines.stretch}>
        {[{ name: tx(lang, "stats.weekAgainst"), c: week }, { name: tx(lang, "stats.monthAgainst"), c: month }].map(({ name, c }) => (
          <div key={name} className="mb-3 last:mb-0">
            <Kicker className="mb-1">{name}</Kicker>
            {c.now ? (
              <>
                <Delta lang={lang} label={tx(lang, "stats.numTakenIn")} now={c.now.revenue} before={c.before?.revenue ?? null} format={(n) => cash(n, true)} />
                <Delta lang={lang} label={tx(lang, "board.leftAfterCost")} now={c.now.profit} before={c.before?.profit ?? null} format={(n) => cash(n, true)} />
                <Delta lang={lang} label={tx(lang, "stats.salesWord")} now={c.now.units} before={c.before?.units ?? null} format={(n) => String(n)} />
              </>
            ) : <p className="text-sm text-muted">{tx(lang, "stats.noDatedSaleYet")}</p>}
          </div>
        ))}
      </DeskFold>

      <DeskFold s={st} id="pace" title={tx(lang, "stats.foldPace")} line={m.days.median == null ? tx(lang, "stats.paceNeedDates") : tx(lang, "stats.paceLine", { median: m.days.median, share: pct(m.sellThrough) })}>
        <Gauge value={m.sellThrough} label={tx(lang, "stats.sellThrough")} caption={tx(lang, "stats.gaugeCaption", { sold: m.units.sold, total: m.units.sold + stockUnits })} />
        {m.days.n ? (
          <div className="mt-5">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
              <Kicker>{tx(lang, "stats.daysArrivalSale")}</Kicker>
              <span className="text-xs text-muted tabular-nums">{tx(lang, "stats.medianLine", { m: m.days.median ?? 0, f: m.days.fastest ?? 0, s: m.days.slowest ?? 0 })}</span>
            </div>
            <Histogram rows={m.days.buckets} />
          </div>
        ) : null}
        {quick.length ? (
          <div className="mt-5">
            <Kicker className="mb-2">{tx(lang, "stats.quickest")}</Kicker>
            <Bars lang={lang} rows={quick.map((row) => ({ label: row.label, value: row.avgDays ?? 0, text: `${row.avgDays} d`, sub: tx(lang, "stats.soldSub", { n: row.soldUnits }), tone: TONES.teal }))} limit={5} />
          </div>
        ) : null}
      </DeskFold>

      <DeskFold s={st} id="aging" title={tx(lang, "stats.foldAging")} line={m.units.onHand === 0 ? tx(lang, "stats.agingNone") : late ? tx(lang, "stats.agingLate", { n: late, verb: lang === "es" ? (late === 1 ? "lleva" : "llevan") : (late === 1 ? "has" : "have"), cost: cash(lateCost, true) }) : `${tx(lang, "stats.agingOk")}${m.aging.avg != null ? tx(lang, "stats.agingAvg", { avg: m.aging.avg }) : ""}`}>
        <AgeColumns buckets={m.aging.buckets} />
        <p className="mt-3 text-sm text-muted">{tx(lang, "stats.agingBody")}{m.aging.undated ? tx(lang, "stats.agingUndated", { n: m.aging.undated, verb: lang === "es" ? (m.aging.undated === 1 ? "tiene" : "tienen") : (m.aging.undated === 1 ? "has" : "have") }) : ""}</p>
        {m.aging.oldest.length ? (
          <ul className="mt-3 border-t border-line">
            {m.aging.oldest.slice(0, 5).map(({ piece, days }, index) => (
              <li key={piece.id} className="row-in flex items-center justify-between gap-3 border-b border-line py-2.5 last:border-b-0" style={{ animationDelay: `${index * 45}ms` }}>
                <span className="min-w-0">
                  <span className="block text-sm text-ink">{piece.name}</span>
                  <span className="block text-xs tabular-nums text-muted">{[sizeName(piece), tx(lang, "stats.costWord", { x: cash(piece.costCents) }), piece.askCents ? tx(lang, "stats.askingWord", { x: cash(piece.askCents) }) : tx(lang, "stats.noAsk")].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="shrink-0 rounded-full px-2.5 py-1 text-xs font-medium tabular-nums" style={{ background: `color-mix(in srgb, ${litTone(ageTone(days))} 24%, transparent)`, color: "var(--v-ink)" }}>{days} d</span>
              </li>
            ))}
          </ul>
        ) : null}
      </DeskFold>

      <DeskFold s={st} id="stock" title={tx(lang, "stats.foldStock")} line={stockUnits ? `${tx(lang, "stats.stockLine", { cost: cash(m.stockCost, true) })}${m.stockAsk ? tx(lang, "stats.stockAskPart", { x: cash(m.stockAsk, true) }) : ""}` : tx(lang, "stats.stockNone")}>
        <Split parts={[
          { label: tx(lang, "floor.onHand"), value: m.onHandCost, tone: TONES.green, text: cash(m.onHandCost, true) },
          { label: tx(lang, "stats.onTheWay"), value: m.incomingCost, tone: TONES.blue, text: cash(m.incomingCost, true) },
        ]} />
        {m.stockAsk ? (
          <p className="mt-3 text-sm leading-relaxed text-muted">
            {tx(lang, "stats.stockBody")} <span className="tabular-nums text-ink">{cash(m.stockAsk, true)}</span>{tx(lang, "stats.stockBodyTail")}<span className="tabular-nums text-ink">{cash(m.stockAsk - m.stockAskCost, true)}</span>{tx(lang, "stats.stockOverCost")}{m.unaskedUnits ? tx(lang, "stats.stockUnasked", { n: m.unaskedUnits, word: tx(lang, m.unaskedUnits === 1 ? "common.piece" : "common.pieces") }) : ""}
          </p>
        ) : null}
        <div className="mt-4">
          <Kicker className="mb-2">{tx(lang, "stats.whereMoneyWaits")}</Kicker>
          <Bars lang={lang} rows={m.byProduct.filter((row) => row.stockUnits > 0).sort((a, b) => b.stockCost - a.stockCost).map((row) => ({ label: row.label, value: row.stockCost, text: cash(row.stockCost, true), sub: tx(lang, "stats.piecesSub", { n: row.stockUnits, word: tx(lang, row.stockUnits === 1 ? "common.piece" : "common.pieces") }), tone: TONES.amber }))} empty={tx(lang, "stats.nothingWaiting")} />
        </div>
      </DeskFold>

      <DeskFold s={st} id="product" title={tx(lang, "history.byProduct")} line={lines.product}>
        <SalesBoard lang={lang} title={tx(lang, "stats.salesByProduct")} rows={salesOf(m.sales, lang)} bare />
      </DeskFold>

      <DeskFold s={st} id="sizes" title={tx(lang, "stats.foldSizes")} line={topSize && topSize.soldUnits > 1 ? tx(lang, "stats.sizeLine", { label: topSize.label, n: topSize.soldUnits, stock: topSize.stockUnits }) : lines.sizes}>
        <PairBars lang={lang} rows={sizeRows} aLabel={tx(lang, "status.sold")} bLabel={tx(lang, "stats.stillHere")} extraLabel={tx(lang, "stats.shareSold")} aTone={TONES.blue} limit={8} empty={tx(lang, "stats.noSizes")} />
      </DeskFold>

      <DeskFold s={st} id="channels" title={tx(lang, "stats.foldChannels")} line={channels.length ? tx(lang, "stats.channelLine", { label: channels[0].label, amount: cash(channels[0].revenue, true) }) : tx(lang, "stats.channelNone")}>
        {channels.length ? (
          <div className="mb-4">
            <Kicker className="mb-2">{tx(lang, "stats.whereSold")}</Kicker>
            <Split parts={channels.slice(0, 6).map((row, i) => ({ label: row.label, value: row.revenue, tone: hue[i % hue.length], text: cash(row.revenue, true) }))} />
          </div>
        ) : null}
        <div>
          <Kicker className="mb-2">{tx(lang, "stats.clients")}</Kicker>
          {clients.length ? (
            <Bars lang={lang} rows={clients.map((row) => ({ label: row.label, value: row.revenue, text: cash(row.revenue, true), sub: tx(lang, "stats.buysSub", { n: row.soldUnits, word: tx(lang, row.soldUnits === 1 ? "stats.buyOne" : "stats.buyOther") }), tone: TONES.copper }))} limit={5} />
          ) : <p className="text-sm text-muted">{tx(lang, "stats.noBuyer")}</p>}
        </div>
      </DeskFold>

      <DeskFold s={st} id="sources" title={tx(lang, "editor.boughtFrom")} line={sources.length ? (sources.some((row) => row.soldUnits) ? tx(lang, "stats.sourceLine", { label: sources.slice().sort((a, b) => b.soldUnits - a.soldUnits)[0].label }) : lines.sources) : tx(lang, "stats.sourceNone")}>
        <PairBars lang={lang} rows={sources.map((row) => ({ label: row.label, a: row.soldUnits, b: row.stockUnits, extra: row.margin != null ? tx(lang, "stats.marginWord", { p: pct(row.margin) }) : undefined }))} aLabel={tx(lang, "status.sold")} bLabel={tx(lang, "stats.stillHere")} aTone={TONES.teal} empty={tx(lang, "stats.sourcesEmpty")} />
      </DeskFold>

      <DeskFold s={st} id="where" title={tx(lang, "stats.foldWhere")} line={lines.where}>
        <Ring lang={lang} bare title={tx(lang, "stats.foldWhere")} parts={[
          { label: tx(lang, "floor.onHand"), value: m.units.onHand, color: "#5f8f72" },
          { label: tx(lang, "status.incoming"), value: m.units.incoming, color: "#5d86ad" },
          { label: tx(lang, "status.sold"), value: pieces.filter((piece) => piece.status === "sold").reduce((sum, piece) => sum + piece.qty, 0), color: "#c47b4a" },
          { label: tx(lang, "status.archiveNoun"), value: m.units.archived, color: "#4f7f8a" },
        ]} />
      </DeskFold>

      <DeskFold s={st} id="place" title={tx(lang, "stats.foldPlace")} line={lines.place}>
        <Ring lang={lang} bare title={tx(lang, "stats.foldPlace")} parts={[
          { label: tx(lang, "editor.home"), value: m.stock.filter((piece) => piece.place === "home").reduce((sum, piece) => sum + piece.qty, 0), color: "#5f8f72" },
          { label: tx(lang, "editor.car"), value: m.stock.filter((piece) => piece.place === "car").reduce((sum, piece) => sum + piece.qty, 0), color: "#5d86ad" },
          { label: tx(lang, "stats.notMarked"), value: m.stock.filter((piece) => !piece.place).reduce((sum, piece) => sum + piece.qty, 0), color: "#b08a3e" },
        ]} />
      </DeskFold>

      {adsOn ? (
        <DeskFold s={st} id="ads" title={tx(lang, "ads.title")} line={lines.ads}>
          <AdBoard lang={lang} ads={ads} pieces={pieces} bare />
        </DeskFold>
      ) : null}
    </div>
  );
}
