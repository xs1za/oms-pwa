import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { getAccessToken, sessionChangedEvent } from "../../../auth/session";
import { useToast } from "../../../ui/toast/ToastProvider";
import { logoutEverywhere } from "./logout";

export function LogoutButton() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const showToast = useToast();
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(() => getAccessToken() !== null);

  useEffect(() => {
    const update = () => setActive(getAccessToken() !== null);
    update();
    window.addEventListener(sessionChangedEvent, update);
    return () => window.removeEventListener(sessionChangedEvent, update);
  }, []);

  if (!active) return null;

  const handleLogout = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await logoutEverywhere({ queryClient });
      showToast(result.remoteSucceeded ? "Вы вышли из аккаунта." : "Сеанс завершён на устройстве.");
      navigate("/login", { replace: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      className="button button--logout"
      type="button"
      onClick={() => void handleLogout()}
      disabled={busy}
      aria-busy={busy}
    >
      {busy ? "Выходим…" : "Выйти"}
    </button>
  );
}
