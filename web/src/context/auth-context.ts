import { createContext } from "react";

export interface AuthState {
  user: { username: string; role: string | null } | null;
  allowedCameras: string[];
  isLoading: boolean;
  isAuthenticated: boolean; // true if auth is required
  // True while the backend looks unreachable (no response, or a 500/502/503/504)
  // rather than rejecting the request. nginx serves the app shell before
  // the backend is up, so this drives the starting-up message.
  isStartingUp: boolean;
}

interface AuthContextType {
  auth: AuthState;
  login: (user: AuthState["user"]) => void;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextType>({
  auth: {
    user: null,
    allowedCameras: [],
    isLoading: true,
    isAuthenticated: false,
    isStartingUp: false,
  },
  login: () => {},
  logout: () => {},
});
