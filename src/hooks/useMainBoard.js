import { useEffect, useRef, useState } from "react";
import { ROLES } from "../constants/roles";
import { prepareAnnouncementImage } from "../utils/imageUpload";
import { fileToBase64 } from "../utils/attachmentRules";
import { friendlyMessage } from "../utils/loadFailure";
import useFallbackRefresh from "./useFallbackRefresh";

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
    attachments: Array.isArray(post.attachments) ? post.attachments : [],
    reactions,
  };
}

function readTotal(res) {
  const header = Number(res.headers?.get?.("X-Total-Count"));
  return Number.isFinite(header) && header >= 0 ? header : null;
}

export default function useMainBoard(token, authHeader, socket, showToast) {
  const [posts, setPosts] = useState([]);
  // How many posts exist in total (the server sends the newest page first), for the "Show older posts" button.
  const [postsTotal, setPostsTotal] = useState(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [postContent, setPostContent] = useState("");
  const [postImageName, setPostImageName] = useState("");
  const [postFiles, setPostFiles] = useState([]);
  const [publishing, setPublishing] = useState(false);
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
      .then((res) => {
        setPostsTotal(readTotal(res));
        return res.json();
      })
      .then((data) => setPosts(Array.isArray(data) ? data.map(mapPost) : []))
      .catch(() => showToast("Could not load the Main Board feed."));
  }, [token, authHeader]);

  // "Show older posts": the next page under the posts already on screen.
  const loadOlderPosts = async () => {
    if (loadingOlder) return;
    setLoadingOlder(true);
    try {
      const res = await fetch(`${API_BASE}/posts?offset=${posts.length}`, { headers: { ...authHeader } });
      if (!res.ok) throw new Error("not ok");
      const total = readTotal(res);
      const data = await res.json();
      if (!Array.isArray(data)) throw new Error("not a list");
      setPosts((items) => {
        const seen = new Set(items.map((post) => post.id));
        return [...items, ...data.map(mapPost).filter((post) => !seen.has(post.id))];
      });
      if (total !== null) setPostsTotal(total);
    } catch {
      showToast("Could not load older posts. Please try again.");
    } finally {
      setLoadingOlder(false);
    }
  };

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

  // On the hosted website there is no live connection, so ask for the feed again once a minute (quietly: a failed
  // refresh keeps what is on screen and says nothing).
  useFallbackRefresh(
    socket,
    async () => {
      const res = await fetch(`${API_BASE}/posts`, { headers: { ...authHeader } });
      if (!res.ok) return;
      const total = readTotal(res);
      const data = await res.json();
      if (Array.isArray(data)) {
        if (total !== null) setPostsTotal(total);
        setPosts((current) => {
          const next = data.map(mapPost);
          const same = current.length === next.length && current.every((post, i) => post.id === next[i].id && JSON.stringify(post.reactions) === JSON.stringify(next[i].reactions));
          if (same) return current;
          // Keep any older posts the person already loaded under the fresh newest page: those not in it that are
          // no newer than its last post (a post that was deleted from the newest page is not kept).
          if (next.length === 0) return next;
          const fresh = new Set(next.map((post) => post.id));
          const boundary = new Date(next[next.length - 1].createdAt).getTime();
          const older = current.filter((post) => !fresh.has(post.id) && new Date(post.createdAt).getTime() <= boundary);
          return [...next, ...older];
        });
      }
    },
    { enabled: Boolean(token) }
  );

  const handleMainBoardPost = async () => {
    const content = postContent.trim();
    if (!content || publishing) return;
    const imageFile = fileInputRef.current?.files?.[0];
    setPublishing(true);
    try {
      // Pictures are shrunk first, and files are turned into text the server can receive.
      const image = imageFile ? await prepareAnnouncementImage(imageFile) : null;
      const attachments = await Promise.all(
        postFiles.map(async (file) => ({ name: file.name, data: await fileToBase64(file) }))
      );

      const res = await fetch(`${API_BASE}/posts`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeader },
        body: JSON.stringify({ body: content, image, attachments }),
      });
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({}));
        showToast(
          error ||
            (res.status === 413
              ? "That upload is too large. A picture and files can total 3 MB."
              : "Could not publish the announcement.")
        );
        return;
      }
      const created = await res.json().catch(() => null);
      if (created?.id) {
        setPosts((items) =>
          items.some((existing) => existing.id === String(created.id)) ? items : [mapPost(created), ...items]
        );
      }
      setPostContent("");
      setPostImageName("");
      setPostFiles([]);
      if (fileInputRef.current) fileInputRef.current.value = "";
      showToast("Announcement published successfully to Main Board!");
    } catch (error) {
      showToast(friendlyMessage(error, "Could not publish the announcement."));
    } finally {
      setPublishing(false);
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
    postsTotal,
    loadingOlder,
    loadOlderPosts,
    postContent,
    setPostContent,
    fileInputRef,
    postImageName,
    setPostImageName,
    postFiles,
    setPostFiles,
    publishing,
    handleMainBoardPost,
    toggleReaction,
    deletePost,
  };
}
