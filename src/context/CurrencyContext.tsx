import React, { createContext, useContext, useState, useEffect, useMemo } from "react";
import { DEFAULT_USD_IQD_RATE, isValidUsdIqdRate } from "@/lib/exchange-rate";
import { ceilUsdPrice } from "@/lib/usd-price";

export interface CurrencyInfo {
  code: string;
  symbol: string;
  nameAr: string;
  nameEn: string;
  flag: string;
  isPrimary?: boolean;
  decimals?: number;
}

export const KNOWN_CURRENCIES: CurrencyInfo[] = [
  {
    code: "IQD",
    symbol: "د.ع",
    nameAr: "دينار عراقي",
    nameEn: "Iraqi Dinar",
    flag: "🇮🇶",
    isPrimary: true,
    decimals: 0,
  },
  {
    code: "USD",
    symbol: "$",
    nameAr: "دولار أمريكي",
    nameEn: "US Dollar",
    flag: "🇺🇸",
    isPrimary: true,
    decimals: 2,
  },
  {
    code: "SAR",
    symbol: "ر.س",
    nameAr: "ريال سعودي",
    nameEn: "Saudi Riyal",
    flag: "🇸🇦",
    decimals: 2,
  },
  { code: "EUR", symbol: "€", nameAr: "يورو", nameEn: "Euro", flag: "🇪🇺", decimals: 2 },
  {
    code: "GBP",
    symbol: "£",
    nameAr: "جنيه إسترليني",
    nameEn: "British Pound",
    flag: "🇬🇧",
    decimals: 2,
  },
  {
    code: "AED",
    symbol: "د.إ",
    nameAr: "درهم إماراتي",
    nameEn: "UAE Dirham",
    flag: "🇦🇪",
    decimals: 2,
  },
  {
    code: "KWD",
    symbol: "د.ك",
    nameAr: "دينار كويتي",
    nameEn: "Kuwaiti Dinar",
    flag: "🇰🇼",
    decimals: 3,
  },
  {
    code: "BHD",
    symbol: "د.ب",
    nameAr: "دينار بحريني",
    nameEn: "Bahraini Dinar",
    flag: "🇧🇭",
    decimals: 3,
  },
  {
    code: "OMR",
    symbol: "ر.ع",
    nameAr: "ريال عماني",
    nameEn: "Omani Rial",
    flag: "🇴🇲",
    decimals: 3,
  },
  {
    code: "QAR",
    symbol: "ر.ق",
    nameAr: "ريال قطري",
    nameEn: "Qatari Riyal",
    flag: "🇶🇦",
    decimals: 2,
  },
  {
    code: "EGP",
    symbol: "ج.م",
    nameAr: "جنيه مصري",
    nameEn: "Egyptian Pound",
    flag: "🇪🇬",
    decimals: 2,
  },
  {
    code: "TRY",
    symbol: "₺",
    nameAr: "ليرة تركية",
    nameEn: "Turkish Lira",
    flag: "🇹🇷",
    decimals: 2,
  },
  {
    code: "JOD",
    symbol: "د.أ",
    nameAr: "دينار أردني",
    nameEn: "Jordanian Dinar",
    flag: "🇯🇴",
    decimals: 3,
  },
  {
    code: "CAD",
    symbol: "CA$",
    nameAr: "دولار كندي",
    nameEn: "Canadian Dollar",
    flag: "🇨🇦",
    decimals: 2,
  },
  {
    code: "AUD",
    symbol: "AU$",
    nameAr: "دولار أسترالي",
    nameEn: "Australian Dollar",
    flag: "🇦🇺",
    decimals: 2,
  },
  {
    code: "JPY",
    symbol: "¥",
    nameAr: "ين ياباني",
    nameEn: "Japanese Yen",
    flag: "🇯🇵",
    decimals: 0,
  },
];

/** Where the shop's last-known dollar rate is kept on the device. */
const RATE_CACHE_KEY = "app_usd_iqd_rate";

// A catalogue renders hundreds of prices with the same three decimal rules.
const priceFormats: Record<number, Intl.NumberFormat> = Object.fromEntries(
  [0, 2, 3].map((digits) => [
    digits,
    new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }),
  ]),
);

const DEFAULT_RATES: Record<string, number> = {
  USD: 1,
  IQD: DEFAULT_USD_IQD_RATE,
  SAR: 3.75,
  EUR: 0.92,
  GBP: 0.78,
  AED: 3.67,
  KWD: 0.306,
  BHD: 0.376,
  OMR: 0.385,
  QAR: 3.64,
  EGP: 48.5,
  TRY: 32.8,
  JOD: 0.709,
  CAD: 1.36,
  AUD: 1.52,
  JPY: 155.0,
};

interface CurrencyContextType {
  currency: string;
  setCurrency: (code: string) => void;
  usdIqdRate: number;
  rates: Record<string, number>;
  currencies: CurrencyInfo[];
  convertFromIQD: (iqdAmount: number, targetCurrency?: string) => number;
  convertFromUSD: (usdAmount: number, targetCurrency?: string) => number;
  formatIQDPrice: (iqdAmount: number, targetCurrency?: string) => string;
  formatUSDPrice: (usdAmount: number, targetCurrency?: string) => string;
  formatGenericPrice: (price: number | string, targetCurrency?: string) => string;
  getCurrencyInfo: (code: string) => CurrencyInfo;
  loading: boolean;
  refreshRates: () => Promise<void>;
}

const CurrencyContext = createContext<CurrencyContextType | undefined>(undefined);

export const CurrencyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currency, setCurrencyState] = useState<string>("IQD");

  const [usdIqdRate, setUsdIqdRate] = useState<number>(DEFAULT_USD_IQD_RATE);
  const [rates, setRates] = useState<Record<string, number>>(DEFAULT_RATES);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("app_currency");
      if (saved) setCurrencyState(saved);
      /*
        The shop's rate as of this device's last visit, so a shopper reading
        in dollars does not see every price at the default rate for the moment
        before `/api/exchange-rates` answers.
      */
      const savedRate = Number(localStorage.getItem(RATE_CACHE_KEY));
      if (isValidUsdIqdRate(savedRate)) {
        setUsdIqdRate(savedRate);
        setRates((prev) => ({ ...prev, IQD: savedRate }));
      }
    } catch {
      /* storage unavailable */
    }
  }, []);

  const setCurrency = (code: string) => {
    setCurrencyState(code);
    try {
      localStorage.setItem("app_currency", code);
    } catch {
      /* storage unavailable */
    }
  };

  const fetchExchangeRates = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/exchange-rates");
      if (res.ok) {
        const data = await res.json();
        if (data.rates && typeof data.rates === "object") {
          setRates((prev) => ({ ...prev, ...data.rates }));
        }
        if (isValidUsdIqdRate(data.usdIqdRate)) {
          const rate = Number(data.usdIqdRate);
          setUsdIqdRate(rate);
          setRates((prev) => ({ ...prev, IQD: rate }));
          try {
            localStorage.setItem(RATE_CACHE_KEY, String(rate));
          } catch {
            /* storage unavailable */
          }
        }
      }
    } catch (err) {
      console.warn("Failed to fetch exchange rates, using defaults:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchExchangeRates();
  }, []);

  const getCurrencyInfo = (code: string): CurrencyInfo => {
    const found = KNOWN_CURRENCIES.find((c) => c.code.toUpperCase() === code.toUpperCase());
    if (found) return found;
    return {
      code,
      symbol: code,
      nameAr: code,
      nameEn: code,
      flag: "🌐",
      decimals: 2,
    };
  };

  const convertFromIQD = (iqdAmount: number, targetCurrency: string = currency): number => {
    const numericIqd = Number(iqdAmount) || 0;
    if (targetCurrency.toUpperCase() === "IQD") return numericIqd;
    const effectiveIqdRate = rates["IQD"] || usdIqdRate || DEFAULT_USD_IQD_RATE;
    // Step 1: Convert IQD -> USD
    const usdAmount = numericIqd / effectiveIqdRate;

    if (targetCurrency.toUpperCase() === "USD") {
      return usdAmount;
    }

    // Step 2: Convert USD -> Target Currency
    const targetRate = rates[targetCurrency.toUpperCase()] || 1;
    return usdAmount * targetRate;
  };

  const convertFromUSD = (usdAmount: number, targetCurrency: string = currency): number => {
    const numericUsd = Number(usdAmount) || 0;
    if (targetCurrency.toUpperCase() === "USD") return numericUsd;

    const targetRate =
      rates[targetCurrency.toUpperCase()] ||
      (targetCurrency.toUpperCase() === "IQD" ? usdIqdRate : 1);
    return numericUsd * targetRate;
  };

  const formatPrice = (amount: number, target: string) => {
    const { code, symbol, decimals = 2 } = getCurrencyInfo(target);
    const number = priceFormats[decimals].format(
      code === "USD" ? ceilUsdPrice(amount) : code === "IQD" ? Math.round(amount) : amount,
    );
    return code === "USD" ? `${symbol}${number}` : `${number} ${symbol}`;
  };

  const formatIQDPrice = (amount: number, target: string = currency) =>
    formatPrice(convertFromIQD(amount, target), target);

  const formatUSDPrice = (amount: number, target: string = currency) =>
    formatPrice(convertFromUSD(amount, target), target);

  /*
    Every amount the shop stores is in dinars — prices, savings, surcharges and
    wallet balances alike (prices start at 7,000). The old guess, "under 500
    must be dollars", turned a 250 IQD saving into "$250.00" in dollar mode and
    into 330,000 د.ع in dinar mode.
  */
  const formatGenericPrice = (
    priceVal: number | string,
    targetCurrency: string = currency,
  ): string => {
    const numeric = Number(String(priceVal).replace(/[^\d.-]/g, "")) || 0;
    return formatIQDPrice(numeric > 0 ? numeric : 0, targetCurrency);
  };

  /*
    One value object per change of currency or rates, not per render.

    Every price on every card reads this context, and a fresh object on each
    render of the provider — which sits at the root and re-renders whenever
    the catalogue query answers — re-rendered every mounted card, memoised or
    not. The functions inside read only the state listed here (and setters),
    so the value made when those last changed is the right one.
  */
  const value = useMemo<CurrencyContextType>(
    () => ({
      currency,
      setCurrency,
      usdIqdRate,
      rates,
      currencies: KNOWN_CURRENCIES,
      convertFromIQD,
      convertFromUSD,
      formatIQDPrice,
      formatUSDPrice,
      formatGenericPrice,
      getCurrencyInfo,
      loading,
      refreshRates: fetchExchangeRates,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currency, usdIqdRate, rates, loading],
  );

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
};

export const useCurrency = () => {
  const context = useContext(CurrencyContext);
  if (!context) {
    throw new Error("useCurrency must be used within a CurrencyProvider");
  }
  return context;
};
