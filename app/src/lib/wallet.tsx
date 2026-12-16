"use client";

/**
 * Signer for Cuota writes. Two paths, both testnet:
 * - Freighter extension, for people who have a Stellar wallet.
 * - Demo wallet, a testnet keypair generated in this browser and kept in
 *   local storage, for judges and anyone without Freighter. It holds no
 *   real money and is labelled as a demo everywhere it appears.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { NETWORK_PASSPHRASE } from "@/lib/cuota";

export type SignerMode = "freighter" | "demo";

export interface Signer {
  mode: SignerMode;
  address: string;
  /** Sign a transaction envelope, returns signed XDR. */
  signTx: (xdr: string) => Promise<string>;
  /** Sign one Soroban auth entry (base64 XDR), returns signed entry XDR. */
  signAuthEntry: (entryXdr: string) => Promise<string>;
}

interface WalletState {
  signer: Signer | null;
  note: string | null;
  busy: boolean;
  connectFreighter: () => Promise<void>;
  useDemoWallet: () => Promise<void>;
  importDemoKey: (secret: string) => Promise<boolean>;
  disconnect: () => void;
}

const WalletContext = createContext<WalletState | null>(null);
const DEMO_KEY_STORAGE = "cuota-demo-secret-testnet";
const SESSION_STORAGE = "cuota-wallet-session";

function rememberSession(mode: SignerMode, address: string) {
  try { window.localStorage.setItem(SESSION_STORAGE, JSON.stringify({ mode, address })); } catch {}
}
function forgetSession() {
  try { window.localStorage.removeItem(SESSION_STORAGE); } catch {}
}

async function demoSignerFromSecret(secret: string): Promise<Signer> {
  const S = await import("@stellar/stellar-sdk");
  const kp = S.Keypair.fromSecret(secret);
  return {
    mode: "demo",
    address: kp.publicKey(),
    signTx: async (xdr) => {
      const tx = S.TransactionBuilder.fromXDR(xdr, NETWORK_PASSPHRASE);
      tx.sign(kp);
      return tx.toXDR();
    },
    signAuthEntry: async (entryXdr) => {
      const entry = S.xdr.SorobanAuthorizationEntry.fromXDR(entryXdr, "base64");
      const server = new S.rpc.Server(
        process.env.NEXT_PUBLIC_RPC_URL ?? "https://soroban-testnet.stellar.org",
      );
      const latest = await server.getLatestLedger();
      const signed = await S.authorizeEntry(
        entry,
        kp,
        latest.sequence + 100,
        NETWORK_PASSPHRASE,
      );
      return signed.toXDR("base64");
    },
  };
}

function freighterSigner(address: string): Signer {
  return {
    mode: "freighter",
    address,
    signTx: async (xdr) => {
      const freighter = await import("@stellar/freighter-api");
      const res = await freighter.signTransaction(xdr, {
        networkPassphrase: NETWORK_PASSPHRASE,
        address,
      });
      if (res.error || !res.signedTxXdr)
        throw new Error("Freighter did not sign. Approve the request in the extension and try again.");
      return res.signedTxXdr;
    },
    signAuthEntry: async (entryXdr) => {
      const S = await import("@stellar/stellar-sdk");
      const freighter = await import("@stellar/freighter-api");
      const entry = S.xdr.SorobanAuthorizationEntry.fromXDR(entryXdr, "base64");
      const server = new S.rpc.Server(
        process.env.NEXT_PUBLIC_RPC_URL ?? "https://soroban-testnet.stellar.org",
      );
      const latest = await server.getLatestLedger();
      const cred = entry.credentials;
      if (cred.type !== "sorobanCredentialsAddress")
        throw new Error("Unexpected authorisation type from the network.");
      const withExpiry = new S.xdr.SorobanAuthorizationEntry({
        credentials: S.xdr.SorobanCredentials.sorobanCredentialsAddress(
          new S.xdr.SorobanAddressCredentials({
            address: cred.address.address,
            nonce: cred.address.nonce,
            signatureExpirationLedger: latest.sequence + 100,
            signature: cred.address.signature,
          }),
        ),
        rootInvocation: entry.rootInvocation,
      });
      const res = await freighter.signAuthEntry(withExpiry.toXDR("base64"), {
        networkPassphrase: NETWORK_PASSPHRASE,
        address,
      });
      if (res.error || !res.signedAuthEntry)
        throw new Error("Freighter did not sign the authorisation. Approve the request and try again.");
      const signed = new S.xdr.SorobanAuthorizationEntry({
        credentials: S.xdr.SorobanCredentials.sorobanCredentialsAddress(
          new S.xdr.SorobanAddressCredentials({
            address: cred.address.address,
            nonce: cred.address.nonce,
            signatureExpirationLedger: latest.sequence + 100,
            signature: S.xdr.ScVal.scvBytes(Buffer.from(res.signedAuthEntry)),
          }),
        ),
        rootInvocation: entry.rootInvocation,
      });
      return signed.toXDR("base64");
    },
  };
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [signer, setSigner] = useState<Signer | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Restore the previous session silently on refresh. Freighter:
    // isAllowed + getAddress never prompt when access was granted
    // before. Demo: rebuild from the stored testnet secret. Only an
    // explicit disconnect clears the session.
    let cancelled = false;
    (async () => {
      try {
        const raw = window.localStorage.getItem(SESSION_STORAGE);
        if (!raw) return;
        const session = JSON.parse(raw) as { mode?: string; address?: string };
        if (session.mode === "freighter") {
          const freighter = await import("@stellar/freighter-api");
          const allowed = await freighter.isAllowed();
          if (!allowed.isAllowed) return;
          const res = await freighter.getAddress();
          if (res.error || !res.address || cancelled) return;
          setSigner(freighterSigner(res.address));
          rememberSession("freighter", res.address);
        } else if (session.mode === "demo") {
          const saved = window.localStorage.getItem(DEMO_KEY_STORAGE);
          if (!saved) return;
          const restored = await demoSignerFromSecret(saved);
          if (!cancelled) setSigner(restored);
        }
      } catch {
        // Locked extension or stale storage: stay disconnected quietly.
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const connectFreighter = useCallback(async () => {
    setBusy(true);
    setNote(null);
    try {
      const freighter = await import("@stellar/freighter-api");
      const allowed = await freighter.isAllowed();
      let address: string | undefined;
      if (!allowed.isAllowed) {
        const access = await freighter.requestAccess();
        if (access.error || !access.address) {
          setNote("Freighter did not grant access. You can still read every bill, or use the demo wallet.");
          return;
        }
        address = access.address;
      } else {
        const res = await freighter.getAddress();
        if (res.error || !res.address) {
          setNote("Freighter is installed but no account came back. Unlock it and try again.");
          return;
        }
        address = res.address;
      }
      setSigner(freighterSigner(address));
      rememberSession("freighter", address);
    } catch {
      setNote("Freighter was not found in this browser. Use the demo wallet instead, it takes one tap.");
    } finally {
      setBusy(false);
    }
  }, []);

  const useDemoWallet = useCallback(async () => {
    setBusy(true);
    setNote(null);
    try {
      let secret = window.localStorage.getItem(DEMO_KEY_STORAGE);
      if (!secret) {
        const S = await import("@stellar/stellar-sdk");
        secret = S.Keypair.random().secret();
        window.localStorage.setItem(DEMO_KEY_STORAGE, secret);
      }
      const demo = await demoSignerFromSecret(secret);
      setSigner(demo);
      rememberSession("demo", demo.address);
    } finally {
      setBusy(false);
    }
  }, []);

  const importDemoKey = useCallback(async (secret: string) => {
    try {
      const s = await demoSignerFromSecret(secret.trim());
      window.localStorage.setItem(DEMO_KEY_STORAGE, secret.trim());
      setSigner(s);
      rememberSession("demo", s.address);
      setNote(null);
      return true;
    } catch {
      setNote("That is not a valid testnet secret key. It starts with S.");
      return false;
    }
  }, []);

  const disconnect = useCallback(() => {
    setSigner(null);
    setNote(null);
    forgetSession();
  }, []);

  const value = useMemo(
    () => ({ signer, note, busy, connectFreighter, useDemoWallet, importDemoKey, disconnect }),
    [signer, note, busy, connectFreighter, useDemoWallet, importDemoKey, disconnect],
  );
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletState {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet outside WalletProvider");
  return ctx;
}
