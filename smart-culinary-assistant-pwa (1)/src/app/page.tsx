"use client";

import { useEffect, useRef, useState } from "react";
import {
  Camera,
  Check,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  CircleHelp,
  Home as HomeIcon,
  Heart,
  Share2,
  Image as ImageIcon,
  Info,
  Keyboard,
  Lightbulb,
  Plus,
  RefreshCw,
  Salad,
  ScanBarcode,
  ShoppingBasket,
  ShoppingCart,
  Smartphone,
  Sparkles,
  ThumbsUp,
  Timer,
  Trash2,
  TriangleAlert,
  X,
  Zap,
} from "lucide-react";
import { BasicIcon, RecipeGlyph } from "@/components/icons";
import { analyzeRecipesDirect, GeminiRequestError } from "@/lib/gemini-client";

/* ---------------------------------- types ---------------------------------- */

type Mode = "home" | "store";

interface Recipe {
  id: string;
  title: string;
  tag: string;
  timeMinutes: number;
  difficulty: string;
  description: string;
  usedProducts: string[];
  urgentProducts: string[];
  buyList: string[];
  steps: string[];
  tip?: string;
}

interface AnalyzeResult {
  ok: boolean;
  isDemo?: boolean;
  warning?: string | null;
  mode: Mode;
  detected: string[];
  summary: string;
  recipes: Recipe[];
  id?: number | null;
}

interface HistoryItem {
  id: number;
  mode: string;
  inputText: string;
  basics: string[];
  hasImage: boolean;
  detected: string[];
  recipes: Recipe[];
  createdAt: string;
}

interface PickedImage {
  dataUrl: string;
  base64: string;
  mimeType: string;
  originalKb: number;
  compressedKb: number;
}

/* -------------------------------- constants -------------------------------- */

const BASICS_STORAGE_KEY = "chef-basics-v1";

const ALL_BASICS = [
  { id: "salt", label: "Соль" },
  { id: "pepper", label: "Чёрный перец" },
  { id: "oil", label: "Растительное масло" },
  { id: "onion", label: "Лук" },
  { id: "garlic", label: "Чеснок" },
  { id: "spices", label: "Базовые специи" },
  { id: "sugar", label: "Сахар" },
  { id: "flour", label: "Мука" },
  { id: "butter", label: "Сливочное масло" },
  { id: "tomatoPaste", label: "Томатная паста" },
  { id: "soy", label: "Соевый соус" },
  { id: "bay", label: "Лавровый лист" },
] as const;

const DEFAULT_BASICS = ["salt", "pepper", "oil", "onion", "garlic", "spices"];

const PRODUCT_CHIPS: Record<Mode, string[]> = {
  home: ["Яйца", "Творог", "Курица", "Картошка", "Сыр", "Молоко", "Рис", "Паста"],
  store: ["Паста", "Куриное филе", "Фарш", "Рыба", "Грибы", "Овощи"],
};

const HOME_GRADIENTS = [
  "from-[#FF5A2D] to-[#FF9A3D]",
  "from-[#0E9F6E] to-[#3ED598]",
  "from-[#8B5CF6] to-[#C084FC]",
];
const STORE_GRADIENTS = [
  "from-[#0E9F6E] to-[#2BC48A]",
  "from-[#0284C7] to-[#38BDF8]",
  "from-[#D97706] to-[#FBBF24]",
];

function norm(s: string) {
  return s.toLowerCase().trim();
}

function isUrgent(product: string, urgent: string[]) {
  const p = norm(product);
  return urgent.some((u) => {
    const uu = norm(u);
    return uu && (p.includes(uu) || uu.includes(p));
  });
}

function formatDate(iso: string) {
  try {
    return new Date(iso).toLocaleString("ru-RU", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

/* ------------------------------- image utils ------------------------------- */

async function compressImage(file: File): Promise<PickedImage> {
  const originalKb = Math.round((file.size / 1024) * 10) / 10;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("Не удалось прочитать фото"));
      i.src = url;
    });
    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Не удалось обработать фото");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    const base64 = dataUrl.split(",")[1] ?? "";
    const compressedKb = Math.round((base64.length * 0.75) / 102.4) / 10;
    return { dataUrl, base64, mimeType: "image/jpeg", originalKb, compressedKb };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ----------------------------------- page ----------------------------------- */

export default function HomePage() {
  const [mode, setMode] = useState<Mode>("home");
  const [text, setText] = useState("");
  const [selectedBasics, setSelectedBasics] = useState<string[]>(DEFAULT_BASICS);
  const [basicsLoaded, setBasicsLoaded] = useState(false);
  const [basicsOpen, setBasicsOpen] = useState(false);
  const [howOpen, setHowOpen] = useState(false);
  const [image, setImage] = useState<PickedImage | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [result, setResult] = useState<AnalyzeResult | null>(null);
  const [openRecipes, setOpenRecipes] = useState<string[]>([]);
  const [checkedBuy, setCheckedBuy] = useState<Record<string, boolean>>({});
  const [history, setHistory] = useState<HistoryItem[]>([]);

  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const inputCardRef = useRef<HTMLDivElement>(null);

  const isHome = mode === "home";
  const basicsLabels = ALL_BASICS.filter((b) => selectedBasics.includes(b.id)).map((b) => b.label);

  const loadingSteps = image
    ? ["Загружаю фото", "Распознаю продукты на фото", "Сопоставляю с базовыми продуктами", "Придумываю 3 рецепта"]
    : ["Читаю ваш список продуктов", "Сопоставляю с базовыми продуктами", "Придумываю 3 рецепта"];

  /* persist basics */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(BASICS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as string[];
        if (Array.isArray(parsed) && parsed.length) {
          setSelectedBasics(parsed.filter((id) => ALL_BASICS.some((b) => b.id === id)));
        }
      }
    } catch {
      /* ignore */
    }
    setBasicsLoaded(true);
  }, []);

  useEffect(() => {
    if (!basicsLoaded) return;
    try {
      localStorage.setItem(BASICS_STORAGE_KEY, JSON.stringify(selectedBasics));
    } catch {
      /* ignore */
    }
  }, [selectedBasics, basicsLoaded]);

  /* loading steps animation */
  useEffect(() => {
    if (!loading) return;
    setLoadingStep(0);
    const iv = setInterval(() => {
      setLoadingStep((s) => Math.min(s + 1, loadingSteps.length - 1));
    }, 1800);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  const loadHistory = async () => {
    try {
      const res = await fetch("/api/history", { cache: "no-store" });
      const data = await res.json();
      if (data?.ok && Array.isArray(data.items)) setHistory(data.items);
    } catch {
      /* history is best-effort */
    }
  };

  useEffect(() => {
    try {
      // После перехода на серверный прокси старый клиентский ключ больше не используется.
      localStorage.removeItem("chef-gemini-key-v1");
    } catch {
      /* localStorage may be unavailable */
    }
    loadHistory();
  }, []);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setErrorCode("BAD_IMAGE");
      setError("Похоже, это не картинка. Выберите фото — камера или галерея подойдут.");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setErrorCode("BAD_IMAGE");
      setError("Фото больше 15 МБ — такое не пройдёт. Попробуйте ещё раз или сделайте фото поменьше.");
      return;
    }
    setError(null);
    setErrorCode(null);
    setCompressing(true);
    try {
      const picked = await compressImage(file);
      setImage(picked);
    } catch {
      setErrorCode("BAD_IMAGE");
      setError("Не получилось загрузить это фото. Попробуйте другое или введите продукты текстом.");
    } finally {
      setCompressing(false);
    }
  };

  const toggleBasic = (id: string) =>
    setSelectedBasics((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const toggleRecipe = (id: string) =>
    setOpenRecipes((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const toggleBuy = (recipeId: string, item: string) => {
    const key = `${recipeId}:${item}`;
    setCheckedBuy((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const isChipActive = (label: string) =>
    text
      .split(",")
      .map((part) => norm(part))
      .includes(norm(label));

  const toggleProduct = (label: string) => {
    setError(null);
    setErrorCode(null);
    const parts = text
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    const index = parts.findIndex((part) => norm(part) === norm(label));
    if (index >= 0) {
      parts.splice(index, 1);
    } else {
      parts.push(label.toLowerCase());
    }
    setText(parts.join(", "));
  };

  const submit = async () => {
    if (loading || compressing) return;
    if (!text.trim() && !image) {
      setErrorCode("EMPTY_INPUT");
      setError(
        isHome
          ? "Сначала добавьте фото холодильника или напишите, что у вас есть — например, «паста»."
          : "Сначала сфотографируйте ценник или упаковку — или напишите продукт, например, «паста».",
      );
      setShakeKey((k) => k + 1);
      inputCardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    setError(null);
    setErrorCode(null);
    setLoading(true);
    setOpenRecipes([]);
    setCheckedBuy({});

    const trimmedText = text.trim();
    const imageBase64 = image?.base64 ?? null;

    try {
      const data = await analyzeRecipesDirect({
        mode,
        text: trimmedText,
        basics: basicsLabels,
        imageBase64,
        mimeType: image?.mimeType ?? null,
      });

      const nextResult: AnalyzeResult = {
        ok: true,
        mode,
        detected: data.detected,
        summary: data.summary,
        recipes: data.recipes,
      };
      setResult(nextResult);

      try {
        await fetch("/api/history", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode,
            text: trimmedText,
            basics: basicsLabels,
            hasImage: Boolean(imageBase64),
            detected: data.detected,
            recipes: data.recipes,
          }),
        });
      } catch {
        /* История — необязательная часть: результат уже показан */
      }
      loadHistory();

      setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
    } catch (e) {
      if (e instanceof GeminiRequestError) {
        setErrorCode(e.isGoogleError ? "GEMINI_API_ERROR" : "GEMINI_CLIENT_ERROR");
        setError(e.message);
      } else {
        setErrorCode("UNKNOWN");
        setError(e instanceof Error && e.message ? e.message : "Не удалось получить рецепты от Google Gemini. Попробуйте ещё раз.");
      }
      setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
    } finally {
      setLoading(false);
    }
  };

  const applyHistory = (item: HistoryItem) => {
    const m: Mode = item.mode === "store" ? "store" : "home";
    setMode(m);
    setText(item.inputText || "");
    const ids: string[] = [];
    for (const label of item.basics || []) {
      const found = ALL_BASICS.find((b) => norm(b.label) === norm(label));
      if (found) ids.push(found.id);
    }
    if (ids.length) setSelectedBasics(ids);
    setImage(null);
    setOpenRecipes([]);
    setCheckedBuy({});
    setError(null);
    setErrorCode(null);
    setResult({
      ok: true,
      mode: m,
      detected: item.detected || [],
      summary:
        m === "home"
          ? "Показываю сохранённый результат из истории."
          : "Показываю сохранённый результат из истории — чек-лист можно отмечать заново.",
      recipes: item.recipes || [],
      id: item.id,
    });
    setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
  };

  const deleteHistory = async (id: number) => {
    setHistory((prev) => prev.filter((h) => h.id !== id));
    try {
      await fetch(`/api/history?id=${id}`, { method: "DELETE" });
    } catch {
      loadHistory();
    }
  };
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [isInstalled, setIsInstalled] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(display-mode: standalone)").matches) {
      setIsInstalled(true);
    }
    const handler = (e: any) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const handleInstallClick = async () => {
    if (installPrompt) {
      installPrompt.prompt();
      const { outcome } = await installPrompt.userChoice;
      if (outcome === "accepted") {
        setInstallPrompt(null);
        setIsInstalled(true);
      }
    } else {
      document.getElementById("install-hint")?.scrollIntoView({ behavior: "smooth" });
    }
  };
  const [favorites, setFavorites] = useState<Recipe[]>([]);
  const [favoritesOpen, setFavoritesOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("chef_favorite_recipes");
      if (saved) setFavorites(JSON.parse(saved));
    } catch {}
  }, []);

  const toggleFavorite = (recipe: Recipe) => {
    setFavorites((prev) => {
      const exists = prev.some((item) => item.title === recipe.title);
      const updated = exists
        ? prev.filter((item) => item.title !== recipe.title)
        : [{ ...recipe, id: recipe.id || String(Date.now()) }, ...prev];
      try {
        localStorage.setItem("chef_favorite_recipes", JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleShareBuyList = async (recipe: Recipe) => {
    const remaining = recipe.buyList.filter(
      (item) => !checkedBuy[`${recipe.id}:${item}`]
    );
    const listToSend = remaining.length > 0 ? remaining : recipe.buyList;
    const text = `🛒 Список покупок для «${recipe.title}»:\n${listToSend
      .map((item) => `• ${item}`)
      .join("\n")}\n\nСобрано в помощнике: ${window.location.origin}`;

    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: recipe.title, text });
        return;
      } catch {}
    }

    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(recipe.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {}
  };

  return (
    <div className="min-h-dvh">
      <div className="relative mx-auto min-h-dvh w-full max-w-[430px] bg-[#FFF7EA] shadow-[0_0_60px_rgba(120,80,20,0.18)]">
        {/* soft background blobs */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-72 overflow-hidden">
          <div className={`absolute -left-16 -top-16 h-48 w-48 rounded-full blur-3xl transition-colors duration-500 ${isHome ? "bg-orange-200/70" : "bg-emerald-200/70"}`} />
          <div className="absolute -right-20 top-10 h-52 w-52 rounded-full bg-amber-200/60 blur-3xl" />
        </div>

        <div className="relative px-4 pb-36 pt-5">
          {/* header */}
          <header className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/app-icon.png" alt="Иконка приложения" className="h-11 w-11 shrink-0 rounded-2xl shadow-md ring-1 ring-black/5" />
            <div className="min-w-0 flex-1">
              <h1 className="text-[20px] font-extrabold leading-tight tracking-tight">Что приготовить?</h1>
              <p className="text-[12.5px] leading-snug text-stone-500">
                {isHome ? "Из того, что уже есть дома" : "Докупить к выбранному продукту"}
              </p>
            </div>
           <button
            type="button"
            onClick={() => setFavoritesOpen(true)}
            aria-label="Избранные рецепты"
            className="relative flex h-8 shrink-0 items-center gap-1 rounded-full bg-white px-2.5 text-[11px] font-bold text-stone-700 shadow-sm active:scale-95"
          >
            <Heart className={`h-3.5 w-3.5 ${favorites.length > 0 ? "fill-rose-500 text-rose-500" : "text-stone-400"}`} />
            {favorites.length > 0 && <span>{favorites.length}</span>}
          </button>

            {!isInstalled && (
            <button
              type="button"
              onClick={handleInstallClick}
              className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-white px-2.5 text-[11px] font-bold text-stone-700 shadow-sm active:scale-95"
            >
              <Smartphone className="h-3.5 w-3.5 text-orange-500" />
              <span>На экран</span>
            </button>
          )}

          </header>

          {/* mode switch */}
          <div className="sticky top-3 z-30 mt-4 rounded-full bg-white/95 p-1.5 shadow-[0_8px_30px_rgba(90,60,10,0.14)] ring-1 ring-stone-100 backdrop-blur">
            <div className="grid grid-cols-2 gap-1.5" role="tablist" aria-label="Режим работы">
              <button
                type="button"
                role="tab"
                aria-selected={isHome}
                onClick={() => setMode("home")}
                className={`flex h-[54px] items-center justify-center gap-2 rounded-full text-[16px] font-extrabold transition-all active:scale-[0.98] ${
                  isHome ? "bg-gradient-to-r from-[#FF5A2D] to-[#FF8A3D] text-white shadow-md shadow-orange-500/30" : "text-stone-500"
                }`}
              >
                <HomeIcon className="h-5 w-5" strokeWidth={2.5} /> Я дома
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={!isHome}
                onClick={() => setMode("store")}
                className={`flex h-[54px] items-center justify-center gap-2 rounded-full text-[16px] font-extrabold transition-all active:scale-[0.98] ${
                  !isHome ? "bg-gradient-to-r from-[#0E9F6E] to-[#16C784] text-white shadow-md shadow-emerald-500/30" : "text-stone-500"
                }`}
              >
                <ShoppingCart className="h-5 w-5" strokeWidth={2.5} /> Я в магазине
              </button>
            </div>
          </div>

          <p className="mt-3 px-1 text-center text-[13px] leading-snug text-stone-500" aria-live="polite">
            {isHome
              ? "Сфотографируйте холодильник или нажмите продукты — придумаю 3 блюда."
              : "Сфотографируйте ценник или упаковку — покажу, что приготовить и что докупить."}
          </p>

          {/* input card */}
          <div
            key={shakeKey}
            ref={inputCardRef}
            className={`mt-4 scroll-mt-28 rounded-[28px] bg-white p-4 shadow-[0_10px_36px_rgba(90,60,10,0.10)] ring-1 ring-stone-100 ${shakeKey > 0 ? "animate-shake" : ""}`}
          >
            {/* photo */}
            <p className="mb-2.5 flex items-center gap-2 text-[14px] font-bold">
              <Camera className="h-4 w-4 text-stone-500" />
              Фото <span className="font-medium text-stone-400">— необязательно, но помогает</span>
            </p>

            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                handleFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <input
              ref={galleryRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                handleFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />

            {compressing ? (
              <div className="flex h-44 flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-stone-200 bg-stone-50">
                <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-stone-300 border-t-orange-500" />
                <p className="text-[14px] font-semibold text-stone-500">Сжимаю фото перед отправкой…</p>
              </div>
            ) : image ? (
              <div className="animate-pop-in relative overflow-hidden rounded-3xl ring-1 ring-stone-200">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image.dataUrl} alt="Предпросмотр загруженного фото" className="h-52 w-full object-cover" />
                <button
                  type="button"
                  onClick={() => setImage(null)}
                  aria-label="Убрать фото"
                  className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full bg-black/55 text-white backdrop-blur transition active:scale-95"
                >
                  <X className="h-5 w-5" />
                </button>
                <span className="absolute bottom-3 left-3 rounded-full bg-black/55 px-3 py-1.5 text-[12px] font-semibold text-white backdrop-blur">
                  Сжато: {image.originalKb} КБ → {image.compressedKb} КБ
                </span>
                <button
                  type="button"
                  onClick={() => galleryRef.current?.click()}
                  className="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-full bg-white/95 px-3.5 py-2 text-[12px] font-bold text-stone-700 shadow transition active:scale-95"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Заменить
                </button>
              </div>
            ) : (
              <div className="rounded-3xl border-2 border-dashed border-stone-200 bg-[#FFFDF7] p-4">
                <div className="mb-3 flex flex-col items-center text-center">
                  <span
                    className={`grid h-14 w-14 place-items-center rounded-2xl shadow-sm ring-1 ${
                      isHome ? "bg-orange-50 text-orange-600 ring-orange-100" : "bg-emerald-50 text-emerald-600 ring-emerald-100"
                    }`}
                  >
                    {isHome ? <HomeIcon className="h-7 w-7" strokeWidth={2.1} /> : <ScanBarcode className="h-7 w-7" strokeWidth={2.1} />}
                  </span>
                  <p className="mt-2.5 max-w-[260px] text-[13px] leading-snug text-stone-500">
                    {isHome ? "Холодильник, полка или просто то, что осталось" : "Ценник, упаковка или сам продукт в руке"}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => cameraRef.current?.click()}
                    className="flex h-[54px] items-center justify-center gap-2 rounded-2xl bg-stone-900 text-[15px] font-bold text-white shadow-sm transition active:scale-[0.97]"
                  >
                    <Camera className="h-5 w-5" /> Камера
                  </button>
                  <button
                    type="button"
                    onClick={() => galleryRef.current?.click()}
                    className="flex h-[54px] items-center justify-center gap-2 rounded-2xl border-2 border-stone-200 bg-white text-[15px] font-bold text-stone-800 transition active:scale-[0.97]"
                  >
                    <ImageIcon className="h-5 w-5" /> Галерея
                  </button>
                </div>
              </div>
            )}

            {/* text */}
            <div className="mt-5">
              <label htmlFor="products-text" className="mb-2 block text-[14px] font-bold">
                {isHome ? "Что у вас есть?" : "Что выбираете?"}{" "}
                <span className="font-medium text-stone-400">— выберите тег или напишите</span>
              </label>
              <div className="relative">
                <textarea
                  id="products-text"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    setError(null);
                    setErrorCode(null);
                  }}
                  rows={3}
                  maxLength={600}
                  placeholder={isHome ? "Например: паста, яйца, творог" : "Например: паста или куриное филе"}
                  className={`w-full resize-none rounded-2xl border-2 bg-[#FFF9F1] px-4 pb-7 pt-3.5 text-[16px] leading-relaxed outline-none transition placeholder:text-stone-400 ${
                    isHome ? "border-stone-200 focus:border-orange-400" : "border-stone-200 focus:border-emerald-400"
                  }`}
                />
                <span className="pointer-events-none absolute bottom-2 right-3.5 text-[11px] font-medium text-stone-400">{text.length}/600</span>
              </div>

              <div className="mt-3 flex flex-wrap gap-2" aria-label="Быстрый выбор продуктов">
                {PRODUCT_CHIPS[mode].map((label) => {
                  const active = isChipActive(label);
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => toggleProduct(label)}
                      aria-pressed={active}
                      className={`flex min-h-[38px] items-center gap-1 rounded-full px-3.5 py-2 text-[13.5px] font-bold ring-1 transition active:scale-95 ${
                        active
                          ? isHome
                            ? "bg-orange-500 text-white ring-orange-500 shadow-sm shadow-orange-500/25"
                            : "bg-emerald-500 text-white ring-emerald-500 shadow-sm shadow-emerald-500/25"
                          : "bg-stone-100 text-stone-700 ring-stone-200 hover:bg-stone-200/70"
                      }`}
                    >
                      {active ? <Check className="h-3.5 w-3.5" strokeWidth={3.2} /> : <Plus className="h-3.5 w-3.5" strokeWidth={3.2} />}
                      {label.toLowerCase()}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* basics */}
            <div className="mt-4 overflow-hidden rounded-2xl border border-stone-200">
              <button
                type="button"
                onClick={() => setBasicsOpen((v) => !v)}
                aria-expanded={basicsOpen}
                className="flex min-h-[58px] w-full items-center gap-2.5 bg-white px-4 text-left transition active:bg-stone-50"
              >
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${isHome ? "bg-orange-50 text-orange-600" : "bg-emerald-50 text-emerald-700"}`}>
                  <ShoppingBasket className="h-[18px] w-[18px]" />
                </span>
                <span className="flex-1">
                  <span className="block text-[15px] font-bold leading-tight">Базовые продукты дома</span>
                  <span className="block text-[12px] text-stone-500">
                    выбрано {selectedBasics.length} — {isHome ? "учту только уместные" : "не попадут в «Докупить»"}
                  </span>
                </span>
                <ChevronDown className={`h-5 w-5 shrink-0 text-stone-400 transition-transform duration-300 ${basicsOpen ? "rotate-180" : ""}`} />
              </button>
              {basicsOpen && (
                <div className="animate-fade-up border-t border-stone-100 bg-[#FFFDF7] p-3">
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label="Базовые продукты">
                    {ALL_BASICS.map((b) => {
                      const active = selectedBasics.includes(b.id);
                      return (
                        <button
                          key={b.id}
                          type="button"
                          role="checkbox"
                          aria-checked={active}
                          onClick={() => toggleBasic(b.id)}
                          className={`flex min-h-[52px] items-center gap-2 rounded-xl border-2 px-2.5 text-left text-[13.5px] font-semibold transition active:scale-[0.98] ${
                            active
                              ? isHome
                                ? "border-orange-300 bg-orange-50 text-orange-950"
                                : "border-emerald-300 bg-emerald-50 text-emerald-950"
                              : "border-stone-200 bg-white text-stone-600"
                          }`}
                        >
                          <span
                            className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-white transition ${
                              active ? (isHome ? "bg-orange-500" : "bg-emerald-500") : "border-2 border-stone-300 bg-white"
                            }`}
                          >
                            {active && <Check className="h-3.5 w-3.5" strokeWidth={3.5} />}
                          </span>
                          <BasicIcon
                            id={b.id}
                            className={`h-[18px] w-[18px] shrink-0 ${active ? (isHome ? "text-orange-600" : "text-emerald-700") : "text-stone-400"}`}
                          />
                          <span className="leading-tight">{b.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-2.5 px-1 text-[12px] leading-snug text-stone-400">
                    По умолчанию включены соль, перец, масло, лук, чеснок и специи. В сладкие блюда ИИ не добавит лук, чеснок и перец.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* results / loading / error */}
          <div ref={resultsRef} className="scroll-mt-24">
            {loading && (
              <section
                className="animate-pop-in mt-5 rounded-[28px] bg-white p-5 shadow-[0_10px_36px_rgba(90,60,10,0.10)] ring-1 ring-stone-100"
                aria-live="polite"
              >
                <div className="flex flex-col items-center text-center">
                  <div className={`flex h-20 w-20 items-center justify-center rounded-full ${isHome ? "bg-orange-50 text-orange-500" : "bg-emerald-50 text-emerald-600"}`}>
                    <ChefHat className="h-10 w-10 animate-bounce-soft" strokeWidth={1.8} />
                  </div>
                  <h2 className="mt-3 text-[19px] font-extrabold">{image ? "Смотрю фото и думаю…" : "Думаю над рецептами…"}</h2>
                  <p className="mt-1 text-[13px] text-stone-500">Обычно занимает 5–15 секунд. Не закрывайте экран.</p>
                </div>
                <ul className="mt-5 space-y-2.5">
                  {loadingSteps.map((step, i) => (
                    <li key={step} className={`flex items-center gap-3 text-[15px] ${i <= loadingStep ? "font-semibold text-stone-800" : "text-stone-400"}`}>
                      {i < loadingStep ? (
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-500 text-white">
                          <Check className="h-4 w-4" strokeWidth={3} />
                        </span>
                      ) : i === loadingStep ? (
                        <span
                          className={`h-7 w-7 shrink-0 animate-spin rounded-full border-[3px] ${
                            isHome ? "border-orange-200 border-t-orange-500" : "border-emerald-200 border-t-emerald-500"
                          }`}
                        />
                      ) : (
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-stone-100 text-[12px] font-bold">{i + 1}</span>
                      )}
                      {step}
                      {i === loadingStep && <span className="animate-pulse text-stone-400">…</span>}
                    </li>
                  ))}
                </ul>
                <div className="loading-bar relative mt-5 h-2.5 overflow-hidden rounded-full bg-stone-100">
                  <div
                    className={`relative h-full rounded-full transition-all duration-700 ${
                      isHome ? "bg-gradient-to-r from-[#FF5A2D] to-[#FF9A3D]" : "bg-gradient-to-r from-[#0E9F6E] to-[#2BC48A]"
                    }`}
                    style={{ width: `${Math.min(94, ((loadingStep + 1) / loadingSteps.length) * 100)}%` }}
                  />
                </div>
              </section>
            )}

            {!loading && error && (
              <section className="animate-pop-in mt-5 rounded-[28px] border border-red-200 bg-red-50 p-5" role="alert">
                <div className="flex items-start gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-red-100 text-red-600">
                    <TriangleAlert className="h-6 w-6" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[17px] font-extrabold text-red-950">
                      {errorCode === "GEMINI_API_ERROR" ? "Кулинарный API вернул ошибку" : "Что-то пошло не так"}
                    </h2>
                    {errorCode === "GEMINI_API_ERROR" && (
                      <p className="mt-1 text-[12px] font-bold uppercase tracking-wide text-red-500">Точный текст ответа сервера:</p>
                    )}
                    <p
                      className={`mt-1 select-text break-words text-[14px] leading-relaxed text-red-800 ${
                        errorCode === "GEMINI_API_ERROR" ? "rounded-2xl border border-red-200 bg-white/75 p-3 font-mono text-[12.5px]" : ""
                      }`}
                    >
                      {error}
                    </p>
                    {errorCode === "GEMINI_API_ERROR" && (
                      <p className="mt-2 text-[12.5px] leading-snug text-red-700">
                        Если сервер временно перегружен, приложение уже сделало повторные попытки. Ошибка прокси или Google будет показана выше дословно.
                      </p>
                    )}
                    <div className="mt-4 grid gap-2.5">
                      <button
                        type="button"
                        onClick={submit}
                        className="flex min-h-[50px] items-center justify-center gap-2 rounded-full bg-red-600 px-4 text-[15px] font-bold text-white shadow-sm transition active:scale-[0.98]"
                      >
                        <RefreshCw className="h-4.5 w-4.5" /> Попробовать ещё раз
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setErrorCode(null);
                        }}
                        className="min-h-[48px] rounded-full border border-red-200 bg-white px-4 text-[15px] font-bold text-red-700 transition active:scale-[0.98]"
                      >
                        Понятно
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {!loading && result && (
              <section className="mt-5" aria-live="polite">
                {result.warning && (
                  <div className="mb-3 flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <p className="text-[13px] leading-snug text-amber-800">{result.warning}</p>
                  </div>
                )}

                <div className="rounded-[28px] bg-white p-4 shadow-[0_10px_36px_rgba(90,60,10,0.08)] ring-1 ring-stone-100">
                  <p className="text-[15px] font-semibold leading-relaxed">{result.summary}</p>
                  {result.detected?.length > 0 && (
                    <div className="mt-3">
                      <p className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-stone-400">Найдено у вас</p>
                      <div className="flex flex-wrap gap-1.5">
                        {result.detected.map((d) => (
                          <span
                            key={d}
                            className={`rounded-full px-3 py-1.5 text-[13px] font-semibold ${
                              isHome ? "bg-orange-50 text-orange-800 ring-1 ring-orange-100" : "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-100"
                            }`}
                          >
                            {d}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <h2 className="mt-5 px-1 text-[18px] font-extrabold">{isHome ? "Вот 3 варианта на сегодня" : "3 варианта — что докупить под каждым"}</h2>

                <div className="mt-3 space-y-4">
                  {result.recipes.map((r, idx) => {
                    const gradients = isHome ? HOME_GRADIENTS : STORE_GRADIENTS;
                    const isOpen = openRecipes.includes(r.id);
                    const isHomeExtra = isHome && idx === 2;
                    const boughtCount = r.buyList.filter((item) => checkedBuy[`${r.id}:${item}`]).length;
                    const allBought = r.buyList.length > 0 && boughtCount === r.buyList.length;
                    const isFav = favorites.some((item) => item.title === r.title);

                    return (
                      <article
                        key={`${r.id}-${idx}`}
                        className={`animate-fade-up overflow-hidden rounded-[28px] bg-white shadow-[0_10px_36px_rgba(90,60,10,0.10)] ${
                          isHomeExtra ? "ring-2 ring-violet-300" : "ring-1 ring-stone-100"
                        }`}
                        style={{ animationDelay: `${idx * 90}ms` }}
                      >
                        <div className={`relative h-[96px] bg-gradient-to-r ${gradients[idx % gradients.length]}`}>
                          <span className="absolute left-4 top-4 rounded-full bg-white/95 px-3 py-1.5 text-[13px] font-extrabold text-stone-800 shadow-sm">
                            {r.tag}
                          </span>
                      <button
                      type="button"
                      onClick={() => toggleFavorite(r)}
                      aria-label="В избранное"
                      className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full bg-white/95 shadow-sm transition active:scale-90"
                    >
                      <Heart
                        className={`h-4.5 w-4.5 transition-colors ${
                          isFav ? "fill-rose-500 text-rose-500" : "text-stone-500"
                        }`}
                      />
                    </button>

                          <span className="absolute bottom-3 left-4 flex items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-1 text-[12px] font-bold text-white backdrop-blur">
                            <Timer className="h-3.5 w-3.5" /> {r.timeMinutes} мин · {r.difficulty}
                          </span>
                          <span className="absolute -bottom-2 right-4 text-white/90 drop-shadow-lg" aria-hidden>
                            <RecipeGlyph title={r.title} className="h-[68px] w-[68px]" />
                          </span>
                        </div>

                        <div className="p-5 pt-4">
                          <h3 className="pr-16 text-[22px] font-extrabold leading-tight tracking-tight">{r.title}</h3>
                          {r.description && <p className="mt-1.5 text-[15px] leading-relaxed text-stone-600">{r.description}</p>}

                          {isHomeExtra && r.buyList.length > 0 && (
                            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-violet-600 px-3 py-1.5 text-[12.5px] font-extrabold text-white shadow-sm shadow-violet-500/25">
                              <Sparkles className="h-3.5 w-3.5" />
                              +1–2 продукта
                            </div>
                          )}

                          {r.usedProducts.length > 0 && (
                            <div className="mt-3.5">
                              <p className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-stone-400">
                                {isHome ? "Используем из вашего" : "В блюде"}
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {r.usedProducts.map((p) => {
                                  const urgent = isHome && isUrgent(p, r.urgentProducts);
                                  return (
                                    <span
                                      key={p}
                                      className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-[13px] font-semibold ring-1 ${
                                        urgent ? "bg-red-50 font-bold text-red-700 ring-red-200" : "bg-stone-100 text-stone-700 ring-stone-200/70"
                                      }`}
                                    >
                                      {urgent && <Zap className="h-3 w-3" fill="currentColor" strokeWidth={0} />}
                                      {p}
                                    </span>
                                  );
                                })}
                              </div>
                              {isHome && r.urgentProducts.length > 0 && (
                                <p className="mt-2 flex items-start gap-1.5 text-[12.5px] font-semibold leading-snug text-red-600">
                                  <Zap className="mt-0.5 h-4 w-4 shrink-0" fill="currentColor" strokeWidth={0} />
                                  <span>Сначала используйте: {r.urgentProducts.join(", ")} — их лучше съесть в первую очередь.</span>
                                </p>
                              )}
                            </div>
                          )}

                          {r.buyList.length > 0 && (
                            <div
                              className={`mt-4 rounded-2xl border ${isHomeExtra ? "border-violet-100 bg-violet-50/70 p-3" : "border-emerald-100 bg-[#F0FDF6] p-3.5"}`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <h4
                                  className={`flex items-center gap-1.5 text-[15px] font-extrabold ${
                                    isHomeExtra ? "text-violet-950" : "text-emerald-950"
                                  }`}
                                >
                                  <ShoppingBasket className={`h-4 w-4 ${isHomeExtra ? "text-violet-700" : "text-emerald-700"}`} /> Докупить
                                </h4>
                                {!isHomeExtra && (
                                  <span className={`text-[12px] font-bold ${isHomeExtra ? "text-violet-700" : "text-emerald-700"}`}>
                                    {boughtCount} из {r.buyList.length} куплено
                                  </span>
                                )}
                              </div>
                              {!isHomeExtra && (
                                <div className={`mt-2 h-1.5 overflow-hidden rounded-full ${isHomeExtra ? "bg-violet-100" : "bg-emerald-100"}`}>
                                  <div
                                    className={`h-full rounded-full transition-all duration-300 ${isHomeExtra ? "bg-violet-500" : "bg-emerald-500"}`}
                                    style={{ width: `${(boughtCount / r.buyList.length) * 100}%` }}
                                  />
                                </div>
                              )}
                              <ul className="mt-1.5">
                                {r.buyList.map((item) => {
                                  const key = `${r.id}:${item}`;
                                  const done = Boolean(checkedBuy[key]);
                                  return (
                                    <li key={item}>
                                      <button
                                        type="button"
                                        onClick={() => toggleBuy(r.id, item)}
                                        aria-pressed={done}
                                        className={`flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition ${
                                          isHomeExtra ? "min-h-[44px] active:bg-violet-100/70" : "min-h-[50px] active:bg-emerald-100/70"
                                        }`}
                                      >
                                        <span
                                          className={`grid h-7 w-7 shrink-0 place-items-center rounded-full transition ${
                                            done
                                              ? isHomeExtra
                                                ? "bg-violet-500 text-white"
                                                : "bg-emerald-500 text-white"
                                              : isHomeExtra
                                                ? "border-2 border-violet-300 bg-white text-transparent"
                                                : "border-2 border-emerald-300 bg-white text-transparent"
                                          }`}
                                        >
                                          <Check className="h-4 w-4" strokeWidth={3.2} />
                                        </span>
                                        <span className={`flex-1 text-[15.5px] font-semibold leading-snug ${done ? "text-stone-400 line-through" : "text-stone-800"}`}>
                                          {item}
                                        </span>
                                        {done && (
                                          <span
                                            className={`shrink-0 text-[11px] font-bold uppercase ${isHomeExtra ? "text-violet-600" : "text-emerald-600"}`}
                                          >
                                            есть
                                          </span>
                                        )}
                                      </button>
                                    </li>
                                  );
                                })}
                              </ul>
                              {allBought && (
                                <p
                                  className={`mt-1 flex items-center gap-1.5 px-2 text-[13px] font-bold ${
                                    isHomeExtra ? "text-violet-700" : "text-emerald-700"
                                  }`}
                                >
                                  <CheckCircle2 className="h-4 w-4" /> Всё куплено — можно готовить!
                                </p>
                              )}
                              {!isHomeExtra && (
                                <p className="mt-1 px-2 text-[11.5px] text-emerald-800/60">
                                  Нажимайте на продукт, чтобы вычеркнуть его прямо в магазине.
                                </p>
                              )}
                                                  <button
                      type="button"
                      onClick={() => handleShareBuyList(r)}
                      className={`mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-[13px] font-bold transition active:scale-98 ${
                        isHomeExtra
                          ? "bg-violet-100/80 text-violet-800 hover:bg-violet-100"
                          : "bg-emerald-100/80 text-emerald-800 hover:bg-emerald-100"
                      }`}
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      <span>
                        {copiedId === r.id
                          ? "Список скопирован!"
                          : "Отправить список в Telegram / Viber"}
                      </span>
                    </button>

                            </div>
                          )}

                          {/* recipe spoiler */}
                          <button
                            type="button"
                            onClick={() => toggleRecipe(r.id)}
                            aria-expanded={isOpen}
                            className={`mt-4 flex min-h-[54px] w-full items-center justify-between rounded-full border-2 px-5 text-[16px] font-extrabold transition active:scale-[0.98] ${
                              isOpen
                                ? isHome
                                  ? "border-orange-500 bg-orange-500 text-white"
                                  : "border-emerald-600 bg-emerald-600 text-white"
                                : isHome
                                  ? "border-orange-200 bg-orange-50 text-orange-700"
                                  : "border-emerald-200 bg-emerald-50 text-emerald-800"
                            }`}
                          >
                            <span>{isOpen ? "Свернуть" : isHome ? "Показать рецепт" : "Как готовить"}</span>
                            <ChevronDown className={`h-5 w-5 transition-transform duration-300 ${isOpen ? "rotate-180" : ""}`} />
                          </button>

                          {isOpen && (
                            <div className="animate-fade-up mt-4">
                              <ol className="space-y-3.5">
                                {r.steps.map((step, si) => (
                                  <li key={si} className="flex gap-3">
                                    <span
                                      className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[14px] font-extrabold text-white ${
                                        isHome ? "bg-[#FF5A2D]" : "bg-[#0E9F6E]"
                                      }`}
                                    >
                                      {si + 1}
                                    </span>
                                    <p className="flex-1 pt-1 text-[15px] leading-relaxed text-stone-700">{step}</p>
                                  </li>
                                ))}
                              </ol>
                              {r.tip && (
                                <div className="mt-4 flex items-start gap-2 rounded-2xl border border-amber-100 bg-amber-50 p-3.5 text-[14px] leading-relaxed text-amber-900">
                                  <Lightbulb className="mt-0.5 h-4.5 w-4.5 shrink-0 text-amber-600" />
                                  <p>
                                    <span className="font-bold">Совет:</span> {r.tip}
                                  </p>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>

                <p className="mt-4 px-1 text-center text-[12px] leading-snug text-stone-400">
                  Рецепты придумывает ИИ — проверяйте готовность продуктов и вкусы под себя.
                </p>
              </section>
            )}

            {!loading && !result && !error && (
              <section className="mt-5">
                <button
                  type="button"
                  onClick={() => setHowOpen((v) => !v)}
                  aria-expanded={howOpen}
                  className="flex min-h-[54px] w-full items-center justify-between gap-2 rounded-2xl bg-white/75 px-4 text-left text-[15px] font-extrabold text-stone-800 ring-1 ring-stone-200 transition active:scale-[0.99]"
                >
                  <span className="flex items-center gap-2.5">
                    <CircleHelp className={`h-5 w-5 shrink-0 ${isHome ? "text-orange-500" : "text-emerald-600"}`} />
                    Как пользоваться?
                  </span>
                  <ChevronDown className={`h-5 w-5 shrink-0 text-stone-400 transition-transform duration-300 ${howOpen ? "rotate-180" : ""}`} />
                </button>

                {howOpen && (
                  <div className="animate-fade-up mt-2 rounded-[28px] bg-white p-5 shadow-[0_10px_36px_rgba(90,60,10,0.08)] ring-1 ring-stone-100">
                    <ul className="space-y-3 text-[14.5px] leading-snug text-stone-600">
                      <li className="flex gap-3">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-orange-50 text-orange-600">
                          <Camera className="h-[18px] w-[18px]" />
                        </span>
                        <span>
                          <b className="text-stone-800">Сфотографируйте</b> холодильник, ценник или упаковку — фото сожмётся само перед отправкой.
                        </span>
                      </li>
                      <li className="flex gap-3">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-50 text-amber-700">
                          <Keyboard className="h-[18px] w-[18px]" />
                        </span>
                        <span>
                          <b className="text-stone-800">Или выберите короткий тег</b> — продукт добавится в поле через запятую; повторное нажатие убирает его.
                        </span>
                      </li>
                      <li className="flex gap-3">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700">
                          <ShoppingBasket className="h-[18px] w-[18px]" />
                        </span>
                        <span>
                          <b className="text-stone-800">Отметьте базовые продукты</b> — дома ИИ использует только уместные, а в магазине не включит их в список.
                        </span>
                      </li>
                    </ul>
                    <div className="mt-4 grid grid-cols-3 gap-2 text-center text-[12px] font-bold">
                      <span className="flex items-center justify-center gap-1 rounded-2xl bg-orange-50 px-2 py-2.5 text-orange-700">
                        <Timer className="h-3.5 w-3.5" /> Быстро
                      </span>
                      <span className="flex items-center justify-center gap-1 rounded-2xl bg-emerald-50 px-2 py-2.5 text-emerald-700">
                        <Salad className="h-3.5 w-3.5" /> Полезно
                      </span>
                      <span className="flex items-center justify-center gap-1 rounded-2xl bg-purple-50 px-2 py-2.5 text-purple-700">
                        <ThumbsUp className="h-3.5 w-3.5" /> Вкусно
                      </span>
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>

          {/* history */}
          {history.length > 0 && (
            <section className="mt-6">
              <div className="flex items-baseline justify-between px-1">
                <h2 className="text-[16px] font-extrabold">Недавние запросы</h2>
                <span className="text-[12px] font-semibold text-stone-400">{history.length}</span>
              </div>
              <div className="mt-2.5 space-y-2">
                {history.map((h) => (
                  <div key={h.id} className="flex items-stretch gap-2 rounded-3xl bg-white p-2 shadow-sm ring-1 ring-stone-100">
                    <button
                      type="button"
                      onClick={() => applyHistory(h)}
                      className="flex min-h-[56px] flex-1 items-center gap-3 rounded-2xl px-2 text-left transition active:bg-stone-50"
                    >
                      <span
                        className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${
                          h.mode === "store" ? "bg-emerald-50 text-emerald-700" : "bg-orange-50 text-orange-600"
                        }`}
                      >
                        {h.mode === "store" ? <ShoppingCart className="h-5 w-5" /> : <HomeIcon className="h-5 w-5" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-bold leading-tight">{h.inputText || (h.hasImage ? "Фото продукта" : "Запрос без текста")}</span>
                        <span className="mt-0.5 block truncate text-[12px] text-stone-500">
                          {formatDate(h.createdAt)} · {h.recipes?.length || 3} рецепта
                          {h.detected?.length ? ` · ${h.detected.slice(0, 3).join(", ")}` : ""}
                        </span>
                      </span>
                      <ChevronDown className="h-4 w-4 -rotate-90 shrink-0 text-stone-300" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteHistory(h.id)}
                      aria-label="Удалить из истории"
                      className="grid w-11 shrink-0 place-items-center rounded-2xl text-stone-400 transition active:bg-red-50 active:text-red-600"
                    >
                      <Trash2 className="h-5 w-5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

                  <footer id="install-hint" className="mt-8 px-2 text-center">
          <p className="flex items-start justify-center gap-2 text-[12.5px] leading-relaxed text-stone-400">
            <Smartphone className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Чтобы установить ярлык: нажмите в браузере «Поделиться» (или меню) → «На экран Домой» — приложение будет открываться как обычное, а кнопка анализа всегда внизу.
            </span>
          </p>
        </footer>

        </div>

        {/* sticky thumb-zone CTA */}
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40">
          <div className="mx-auto w-full max-w-[430px] bg-gradient-to-t from-[#FFF7EA] via-[#FFF7EA]/95 to-transparent px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-10">
            <button
              type="button"
              onClick={submit}
              disabled={loading || compressing}
              className={`pointer-events-auto flex h-[62px] w-full items-center justify-center gap-2.5 rounded-full text-[17px] font-extrabold text-white shadow-xl transition active:scale-[0.98] disabled:cursor-wait disabled:opacity-80 ${
                isHome
                  ? "bg-gradient-to-r from-[#FF5A2D] to-[#FF8A3D] shadow-orange-500/35"
                  : "bg-gradient-to-r from-[#0E9F6E] to-[#16C784] shadow-emerald-500/35"
              }`}
            >
              {loading ? (
                <>
                  <span className="h-6 w-6 animate-spin rounded-full border-[3px] border-white/40 border-t-white" />
                  Анализирую…
                </>
              ) : compressing ? (
                <>
                  <span className="h-6 w-6 animate-spin rounded-full border-[3px] border-white/40 border-t-white" />
                  Сжимаю фото…
                </>
              ) : (
                <>
                  {isHome ? <Sparkles className="h-5 w-5" /> : <ShoppingBasket className="h-5 w-5" />}
                  {isHome ? "Придумать из этого" : "Что докупить?"}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
              {favoritesOpen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#FFF7EA]">
          <div className="mx-auto flex w-full max-w-[430px] items-center justify-between border-b border-stone-200/70 bg-white/90 px-4 py-3.5 backdrop-blur">
            <div className="flex items-center gap-2">
              <Heart className="h-5 w-5 fill-rose-500 text-rose-500" />
              <h2 className="text-[17px] font-extrabold text-stone-900">
                Любимые рецепты ({favorites.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setFavoritesOpen(false)}
              className="grid h-9 w-9 place-items-center rounded-full bg-stone-100 text-stone-600 active:scale-95"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="mx-auto w-full max-w-[430px] flex-1 space-y-4 overflow-y-auto px-4 py-5">
            {favorites.length === 0 ? (
              <div className="rounded-3xl bg-white p-8 text-center shadow-sm">
                <Heart className="mx-auto mb-3 h-10 w-10 text-stone-300" />
                <p className="text-[15px] font-bold text-stone-800">Пока пусто</p>
                <p className="mt-1 text-[13px] text-stone-500">
                  Нажимайте на сердечко в карточке любого блюда, чтобы сохранить рецепт навсегда.
                </p>
              </div>
            ) : (
              favorites.map((fav, fIdx) => (
                <article
                  key={`${fav.id}-${fIdx}`}
                  className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-stone-100"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="inline-block rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-bold text-orange-600">
                        {fav.tag} • {fav.timeMinutes} мин
                      </span>
                      <h3 className="mt-1.5 text-[18px] font-extrabold text-stone-900">
                        {fav.title}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleFavorite(fav)}
                      title="Удалить из избранного"
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-rose-50 text-rose-500 active:scale-90"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {fav.description && (
                    <p className="mt-1.5 text-[14px] text-stone-600">{fav.description}</p>
                  )}

                  {(fav.usedProducts?.length > 0 || fav.buyList?.length > 0) && (
                    <div className="mt-3 rounded-2xl bg-stone-50 p-3 text-[13px] text-stone-700">
                      <span className="font-bold">Продукты: </span>
                      {[...(fav.usedProducts || []), ...(fav.buyList || [])].join(", ")}
                    </div>
                  )}

                  {fav.steps?.length > 0 && (
                    <ol className="mt-3.5 space-y-2 border-t border-stone-100 pt-3">
                      {fav.steps.map((st, sIdx) => (
                        <li key={sIdx} className="flex gap-2.5 text-[14px] text-stone-700">
                          <span className="font-extrabold text-orange-500">{sIdx + 1}.</span>
                          <span>{st}</span>
                        </li>
                      ))}
                    </ol>
                  )}

                  {fav.tip && (
                    <p className="mt-3 rounded-xl bg-amber-50 p-2.5 text-[12.5px] text-amber-900">
                      <span className="font-bold">Совет: </span>
                      {fav.tip}
                    </p>
                  )}
                </article>
              ))
            )}
          </div>
        </div>
      )}
</div>
  );
}
