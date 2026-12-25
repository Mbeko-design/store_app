import { createContext, useCallback, useContext, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { isUnlockedRoute, isValidAppPassword, UNLOCK_STORAGE_KEY } from "../validation/password";
import { Button } from "./Button";
import { Field, inputCls } from "./Field";
import { Icon } from "./Icon";

interface AuthContextValue {
  unlocked: boolean;
  unlock: (rawPassword: string) => boolean;
  lock: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("AuthProvider_missing");
  return context;
}

function readUnlocked(): boolean {
  try {
    return window.sessionStorage.getItem(UNLOCK_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [unlocked, setUnlocked] = useState(readUnlocked);

  const unlock = useCallback((rawPassword: string): boolean => {
    if (!isValidAppPassword(rawPassword)) return false;
    try {
      window.sessionStorage.setItem(UNLOCK_STORAGE_KEY, "1");
    } catch {
      // session storage unavailable → still unlock for this render session
    }
    setUnlocked(true);
    return true;
  }, []);

  const lock = useCallback(() => {
    try {
      window.sessionStorage.removeItem(UNLOCK_STORAGE_KEY);
    } catch {
      // ignore
    }
    setUnlocked(false);
  }, []);

  const value = useMemo(() => ({ unlocked, unlock, lock }), [unlocked, unlock, lock]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function LockScreen() {
  const { unlock } = useAuth();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!password.trim()) {
      setError("أدخل كلمة السر");
      return;
    }
    if (!unlock(password)) {
      setError("كلمة السر غير صحيحة");
      return;
    }
  };

  return (
    <div className="grid min-h-dvh place-items-center bg-page p-4">
      <div className="w-full max-w-sm rounded-lg border border-line bg-card p-6 shadow-pop">
        <div className="flex flex-col items-center text-center">
          <img src="/logo.png" alt="" aria-hidden="true" className="size-14 rounded-lg" />
          <h1 className="mt-3 text-xl font-extrabold">بساطه تك</h1>
          <p className="mt-1 text-sm text-ink-3">التطبيق مقفل — أدخل كلمة السر للمتابعة</p>
        </div>

        <form onSubmit={submit} noValidate className="mt-5 space-y-4">
          <Field label="كلمة السر" htmlFor="lock-password" error={error || undefined} required>
            <input
              id="lock-password"
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setError("");
              }}
              aria-invalid={error ? true : undefined}
              className={`${inputCls} ${error ? "border-neg" : ""}`}
            />
          </Field>
          <Button type="submit" variant="primary" className="w-full">
            <Icon name="check" size={16} />
            دخول
          </Button>
        </form>

        <div className="mt-5 border-t border-line pt-4">
          <p className="mb-2 text-center text-xs text-ink-3">صفحات متاحة بدون كلمة سر</p>
          <div className="grid grid-cols-2 gap-2">
            <Link
              to="/shop/pos"
              className="flex min-h-11 items-center justify-center gap-2 rounded-md border border-line bg-page px-3 text-sm font-bold text-ink-2 hover:bg-card"
            >
              <Icon name="receipt" size={16} />
              نقطة البيع
            </Link>
            <Link
              to="/shop/returns"
              className="flex min-h-11 items-center justify-center gap-2 rounded-md border border-line bg-page px-3 text-sm font-bold text-ink-2 hover:bg-card"
            >
              <Icon name="restore" size={16} />
              المرتجعات
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AuthGate({ children }: { children: ReactNode }) {
  const { unlocked } = useAuth();
  return unlocked ? <>{children}</> : <LockScreen />;
}

export { isUnlockedRoute };
