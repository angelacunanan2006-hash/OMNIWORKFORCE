import { useEffect, useRef, useState } from "react";
import { ROLES } from "../constants/roles";

const API_BASE = "/api";

const ROLE_META = {
  [ROLES.ADMIN]: { initials: "AO", author: "Admin Manager" },
  [ROLES.RECRUITERS_HR]: { initials: "HR", author: "HR Specialist" },
  [ROLES.RECRUITMENT]: { initials: "RC", author: "Recruitment Specialist" },
  [ROLES.PAYROLL]: { initials: "PO", author: "Payroll Officer" },
  [ROLES.EMPLOYEE]: { initials: "EM", author: "Team Member" },
};
const REACTION_META = {
  like: { emoji: "👍", label: "Like" },
  love: { emoji: "❤️", label: "Love" },
  celebrate: { emoji: "🎉", label: "Celebrate" },
  insightful: { emoji: "💡", label: "Insightful" },
  support: { emoji: "🙌", label: "Support" },
  fire: { emoji: "🔥", label: "Fire" },
};

function formatTime(iso) {
  const diffMin = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin} min ago`;
  return new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

// Reshapes one post from the backend's shape (author_id, author_email,
// author_role, reactions: {like: {count, reacted}}) into what MainBoard.jsx
// actually renders (initials, author, roleTag, time, reactions with
// emoji/label). The backend has no reason to know about emoji or display
// labels — that's presentation, so it's added here, not stored there.
function mapPost(post) {
  const meta = ROLE_META[post.author_role] || { initials: "??", author: "Team Member" };
  const reactions = {};
  for (const key of Object.keys(REACTION_META)) {
    const r = post.reactions?.[key] || { count: 0, reacted: false };
    reactions[key] = { ...REACTION_META[key], count: r.count, reacted: r.reacted };
  }
  return {
    id: String(post.id),
    initials: meta.initials,
    author: `${meta.author} (${post.author_email})`,
    roleTag: post.author_role,
    time: formatTime(post.created_at),
    createdAt: post.created_at,
    body: post.body,
    image: post.image,
    reactions,
  };
}

export default function useMainBoard(token, authHeader, socket, showToast) {
  const [posts, setPosts] = useState([]);
  const [postContent, setPostContent] = useState("");
  const [postImageName, setPostImageName] = useState("");
  const fileInputRef = useRef(null);

  // Initial load — real data, replacing the old hardcoded seed array
  useEffect(() => {
    // No token means logged out — skip the request instead of firing it
    // and catching the inevitable 401. Also clears stale data from a
    // previous session so it doesn't linger on screen after logout.
    if (!token) {
      setPosts([]);
      return;
    }
    fetch(`${API_BASE}/posts`, { headers: { ...authHeader } })
      .then((res) => res.json())
      .then((data) => setPosts(Array.isArray(data) ? data.map(mapPost) : []))
      .catch(() => showToast("Could not load the Main Board feed."));
  }, [token, authHeader]);

  // Live updates — every connected user, including whoever performed the
  // action, receives these the same way (see server: broadcast() sends to
  // everyone). That's deliberate: it means the UI reacts to exactly one
  // code path whether the change came from this tab or someone else's.
  useEffect(() => {
    if (!socket) return;
    const onCreated = (post) =>
      setPosts((items) =>
        items.some((existing) => existing.id === String(post.id))
          ? items
          : [mapPost(post), ...items]
      );
    const onDeleted = ({ id }) => setPosts((items) => items.filter((post) => post.id !== String(id)));
    const onReactions = ({ postId, counts }) =>
      setPosts((items) =>
        items.map((post) => {
          if (post.id !== String(postId)) return post;
          const reactions = { ...post.reactions };
          for (const key of Object.keys(counts)) {
            reactions[key] = { ...reactions[key], count: counts[key] };
          }
          return { ...post, reactions };
        })
      );

    socket.on("post:created", onCreated);
    socket.on("post:deleted", onDeleted);
    socket.on("post:reactions", onReactions);
    return () => {
      socket.off("post:created", onCreated);
      socket.off("post:deleted", onDeleted);
      socket.off("post:reactions", onReactions);
    };
  }, [socket]);

  const handleMainBoardPost = async () => {
    const content = postContent.trim();
    if (!content) return;
    const file = fileInputRef.current?.files?.[0];

    const send = async (image) => {
      try {
        const res = await fetch(`${API_BASE}/posts`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeader },
          body: JSON.stringify({ body: content, image }),
        });
        if (res.ok) {
          const created = await res.json().catch(() => null);
          if (created?.id) {
            setPosts((items) =>
              items.some((existing) => existing.id === String(created.id))
                ? items
                : [mapPost(created), ...items]
            );
          }
          setPostContent("");
          setPostImageName("");
          if (fileInputRef.current) fileInputRef.current.value = "";
          showToast("Announcement published successfully to Main Board!");
        } else {
          const { error } = await res.json().catch(() => ({}));
          showToast(error || "Could not publish the announcement.");
        }
      } catch {
        showToast("Could not publish the announcement.");
      }
    };

    if (file) {
      const allowedTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"];
      if (!allowedTypes.includes(file.type)) {
        showToast("Please attach a PNG, JPG, WEBP, or GIF image.");
        return;
      }
      if (file.size > 4 * 1024 * 1024) {
        showToast("Image must be 4 MB or smaller.");
        return;
      }
      const reader = new FileReader();
      reader.onload = (event) => send(event.target?.result || null);
      reader.onerror = () => showToast("Could not read the attached image file.");
      reader.readAsDataURL(file);
    } else {
      await send(null);
    }
  };

  const toggleReaction = async (postId, key) => {
    try {
      const res = await fetch(`${API_BASE}/posts/${postId}/reactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeader },
        body: JSON.stringify({ type: key }),
      });
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({}));
        showToast(error || "Could not update your reaction.");
        return;
      }
      const { reacted, counts } = await res.json();
      // Update this viewer's reacted flag immediately and also apply HTTP counts
      // so counts stay accurate even when real-time sockets are unavailable.
      setPosts((items) =>
        items.map((post) => {
          if (post.id !== String(postId)) return post;
          const reactions = { ...post.reactions };
          if (counts && typeof counts === "object") {
            for (const reactionKey of Object.keys(counts)) {
              if (reactions[reactionKey]) {
                reactions[reactionKey] = {
                  ...reactions[reactionKey],
                  count: counts[reactionKey],
                };
              }
            }
          }
          reactions[key] = { ...reactions[key], reacted };
          return { ...post, reactions };
        })
      );
    } catch {
      showToast("Could not update your reaction.");
    }
  };

  const deletePost = async (postId) => {
    try {
      const res = await fetch(`${API_BASE}/posts/${postId}`, {
        method: "DELETE",
        headers: { ...authHeader },
      });
      if (res.ok) {
        setPosts((items) => items.filter((post) => post.id !== String(postId)));
        showToast("Announcement removed from Main Board.");
      } else {
        const { error } = await res.json().catch(() => ({}));
        showToast(error || "Could not remove this announcement.");
      }
    } catch {
      showToast("Could not remove this announcement.");
    }
  };

  return {
    posts,
    postContent,
    setPostContent,
    fileInputRef,
    postImageName,
    setPostImageName,
    handleMainBoardPost,
    toggleReaction,
    deletePost,
  };
}
