// IAuthProvider — placeholder for the future server-side auth layer.
// Per STACK.md §10 Q3, scaffolded as an interface only; no concrete impl.
// When the marketplace ships, plug in Clerk / Auth.js / lucia / plain JWT.

export interface AuthSession {
  userId: string;
  expiresAt: number;
}

export interface IAuthProvider {
  getSession(): Promise<AuthSession | null>;
  signIn(): Promise<AuthSession>;
  signOut(): Promise<void>;
}
