import { useEffect, useState } from "react";

// A picture that lives behind sign-in. A plain <img> cannot send the sign-in header, so the
// picture is fetched first and shown from memory. Ordinary addresses (the bundled photos) are
// used as they are.
export default function AuthImage({ src, authHeader, alt, onFailed }) {
  const [shown, setShown] = useState("");
  const token = authHeader?.Authorization || "";
  const needsSignIn = typeof src === "string" && src.startsWith("/api/");

  useEffect(() => {
    if (!needsSignIn) {
      setShown(src || "");
      return undefined;
    }
    let cancelled = false;
    let objectUrl = "";
    setShown("");
    fetch(src, { headers: token ? { Authorization: token } : {} })
      .then((response) => (response.ok ? response.blob() : Promise.reject(new Error("failed"))))
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setShown(objectUrl);
      })
      .catch(() => {
        if (!cancelled) onFailed?.();
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // onFailed is intentionally left out: a new function each render must not refetch the picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, token, needsSignIn]);

  if (!shown) return <div className="post-image-loading" aria-label="Loading picture" />;
  return <img src={shown} alt={alt} referrerPolicy="no-referrer" onError={onFailed} />;
}
