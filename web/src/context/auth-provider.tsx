import axios from "axios";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { AuthContext, AuthState } from "./auth-context";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [auth, setAuth] = useState<AuthState>({
    user: null,
    allowedCameras: [],
    isLoading: true,
    isAuthenticated: false,
    isStartingUp: false,
  });

  const { data: profile, error } = useSWR("/profile", {
    revalidateOnFocus: false,
    revalidateOnReconnect: true,
    fetcher: (url) =>
      axios.get(url, { withCredentials: true }).then((res) => res.data),
  });

  useEffect(() => {
    if (error) {
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        // auth required but not logged in
        setAuth({
          user: null,
          allowedCameras: [],
          isLoading: false,
          isAuthenticated: true,
          isStartingUp: false,
        });
        return;
      }

      // No response, or a 500/502/503/504, means nginx is serving the app shell
      // but the backend isn't up yet. nginx answers 500 while the backend is
      // down, because its auth_request subrequest fails, so a real 500 also
      // shows the message while SWR retries. Keep isLoading true until then.
      // Other statuses leave the state as it is.
      const isBackendUnreachable =
        !axios.isAxiosError(error) ||
        !error.response ||
        [500, 502, 503, 504].includes(error.response.status);

      if (isBackendUnreachable) {
        setAuth((current) => ({
          ...current,
          isLoading: true,
          isStartingUp: true,
        }));
      }
      return;
    }

    if (profile) {
      if (profile.username && profile.username !== "anonymous") {
        const newUser = {
          username: profile.username,
          role: profile.role || "viewer",
        };

        const allowedCameras = Array.isArray(profile.allowed_cameras)
          ? profile.allowed_cameras
          : [];
        setAuth({
          user: newUser,
          allowedCameras,
          isLoading: false,
          isAuthenticated: true,
          isStartingUp: false,
        });
      } else {
        // Unauthenticated mode (anonymous)
        setAuth({
          user: null,
          allowedCameras: [],
          isLoading: false,
          isAuthenticated: false,
          isStartingUp: false,
        });
      }
    }
  }, [profile, error]);

  const login = (user: AuthState["user"]) => {
    setAuth((current) => ({
      ...current,
      user,
      isLoading: false,
      isAuthenticated: true,
      isStartingUp: false,
    }));
  };

  const logout = () => {
    setAuth({
      user: null,
      allowedCameras: [],
      isLoading: false,
      isAuthenticated: true,
      isStartingUp: false,
    });
    axios.get("/logout", { withCredentials: true });
  };

  return <AuthContext value={{ auth, login, logout }}>{children}</AuthContext>;
}
