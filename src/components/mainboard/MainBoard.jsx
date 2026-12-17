import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import Icon from "../shared/Icon";
import AuthImage from "./AuthImage";
import { ATTACH_HINT, checkPickedFile, downloadWithAuth, fileBadge } from "../../utils/attachmentRules";
import { formatFileSize } from "../../utils/mapEmail";
import HumanAvatar from "../shared/HumanAvatar";
import { ROLES } from "../../constants/roles";
import { AnimatedBarFill, EASE_OUT, SPRING_SNAPPY } from "../shared/MotionPrimitives";
import { friendlyMessage } from "../../utils/loadFailure";

const TOP_HIRED_AGENTS = [
  { rank: 1, name: "Mark Mendoza", account: "Healthcare Voice", hires: 18, tier: "gold" },
  { rank: 2, name: "Sarah Jenkins", account: "Fintech Chat", hires: 14, tier: "silver" },
  { rank: 3, name: "Arsen Cruz", account: "US Telco", hires: 9, tier: "bronze" },
  { rank: 4, name: "Beatriz Alonzo", account: "Customer Support", hires: 7, tier: "default" },
  { rank: 5, name: "Gabriel Mercado", account: "Fintech Chat", hires: 5, tier: "default" },
];

const FEED_FILTERS = [
  { id: "all", label: "All Updates" },
  { id: "Admin Office", label: "Admin Office" },
  { id: "Recruiters & HR", label: "Recruiters & HR" },
  { id: "Payroll Officers", label: "Payroll" },
];

const DRAFT_CATEGORIES = [
  "General Update",
  "Hiring Milestone",
  "Payroll Notice",
  "Policy Update",
];

const CAN_PUBLISH_ROLES = new Set([ROLES.ADMIN, ROLES.RECRUITERS_HR, ROLES.PAYROLL]);

const REACTION_PARTICLES = [
  { x: -18, y: -24, scale: 0.9, delay: 0 },
  { x: 0, y: -32, scale: 1.05, delay: 0.03 },
  { x: 18, y: -22, scale: 0.85, delay: 0.05 },
  { x: -10, y: -16, scale: 0.7, delay: 0.07 },
  { x: 12, y: -15, scale: 0.75, delay: 0.04 },
];

function ReactionIcon({ type, active = false }) {
  const fillColor = active ? "currentColor" : "none";
  const fillOpacity = active ? 0.18 : 0;

  if (type === "like") {
    return (
      <Icon style={{ width: 15, height: 15 }}>
        <path
          fill={fillColor}
          fillOpacity={fillOpacity}
          d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"
        />
      </Icon>
    );
  }
  if (type === "love") {
    return (
      <Icon style={{ width: 15, height: 15 }}>
        <path
          fill={active ? "currentColor" : "none"}
          fillOpacity={active ? 0.24 : 0}
          d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"
        />
      </Icon>
    );
  }
  if (type === "celebrate") {
    return (
      <Icon style={{ width: 15, height: 15 }}>
        <polygon
          fill={fillColor}
          fillOpacity={active ? 0.25 : 0}
          points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"
        />
      </Icon>
    );
  }
  if (type === "support") {
    return (
      <Icon style={{ width: 15, height: 15 }}>
        <path
          fill={fillColor}
          fillOpacity={fillOpacity}
          d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"
        />
        <path d="M9 12l2 2 4-4" />
      </Icon>
    );
  }
  if (type === "fire") {
    return (
      <Icon style={{ width: 15, height: 15 }}>
        <path
          fill={fillColor}
          fillOpacity={active ? 0.25 : 0}
          d="M12 2c1.5 3 4 5.2 4 9a4 4 0 1 1-8 0c0-1.5.5-2.8 1.3-3.9-.2 1.4.6 2.4 1.7 2.4.7 0 1.2-.5 1.2-1.2C12.2 6.4 11.4 4.2 12 2z"
        />
        <path d="M8.5 14.5A4.5 4.5 0 0 0 12 22a5.5 5.5 0 0 0 5.5-5.5c0-2.5-1.2-4.6-2.8-6.4" />
      </Icon>
    );
  }
  return (
    <Icon style={{ width: 15, height: 15 }}>
      <path d="M9 18h6" />
      <path d="M10 22h4" />
      <path
        fill={fillColor}
        fillOpacity={active ? 0.22 : 0}
        d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"
      />
    </Icon>
  );
}

function getIconPopMotion(type) {
  switch (type) {
    case "love":
      return { scale: [1, 1.45, 0.92, 1.22, 1], rotate: [0, -8, 6, 0] };
    case "celebrate":
      return { scale: [1, 1.42, 0.96, 1.15, 1], rotate: [0, -18, 22, -6, 0] };
    case "fire":
      return { scale: [1, 1.38, 0.95, 1.18, 1], y: [0, -4, 0, -2, 0] };
    case "support":
      return { scale: [1, 1.32, 0.94, 1.12, 1], y: [0, -3, 0] };
    case "insightful":
      return { scale: [1, 1.38, 0.96, 1.14, 1], rotate: [0, 10, -8, 0] };
    default:
      return { scale: [1, 1.38, 0.94, 1.14, 1], rotate: [0, -14, 6, 0] };
  }
}

function AnimatedReactionButton({ type, reaction, onToggle }) {
  const [burstKey, setBurstKey] = useState(0);
  const [popKey, setPopKey] = useState(0);
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = () => {
    const willActivate = !reaction.reacted;
    setPopKey((k) => k + 1);
    if (willActivate) {
      const nextBurst = Date.now();
      setBurstKey(nextBurst);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        setBurstKey((current) => (current === nextBurst ? 0 : current));
      }, 650);
    }
    onToggle();
  };

  return (
    <motion.button
      type="button"
      className={`reaction-btn reaction-${type} ${reaction.reacted ? "reacted" : ""}`}
      onClick={handleClick}
      aria-pressed={Boolean(reaction.reacted)}
      aria-label={`${reaction.label} (${reaction.count})`}
      whileHover={{ y: -2, scale: 1.03 }}
      whileTap={{ scale: 0.91 }}
      transition={SPRING_SNAPPY}
    >
      <AnimatePresence>
        {burstKey > 0 && (
          <span className="reaction-burst-layer" aria-hidden="true">
            <motion.span
              key={`float-${burstKey}`}
              className="reaction-burst-float"
              initial={{ opacity: 0, y: 2, scale: 0.6 }}
              animate={{ opacity: [0, 1, 1, 0], y: -26, scale: [0.6, 1.15, 1] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.58, ease: EASE_OUT }}
            >
              +1
            </motion.span>
            {REACTION_PARTICLES.map((particle, idx) => (
              <motion.span
                key={`spark-${burstKey}-${idx}`}
                className="reaction-burst-spark"
                initial={{ opacity: 1, x: 0, y: 0, scale: 0.3 }}
                animate={{
                  opacity: [1, 1, 0],
                  x: particle.x,
                  y: particle.y,
                  scale: [0.3, particle.scale, 0.2],
                }}
                exit={{ opacity: 0 }}
                transition={{
                  duration: 0.52,
                  delay: particle.delay,
                  ease: EASE_OUT,
                }}
              />
            ))}
          </span>
        )}
      </AnimatePresence>

      <motion.span
        key={`icon-${popKey}`}
        className="reaction-icon-wrap"
        animate={popKey > 0 ? getIconPopMotion(type) : { scale: 1, rotate: 0, y: 0 }}
        transition={{ duration: 0.42, ease: EASE_OUT }}
      >
        <ReactionIcon type={type} active={Boolean(reaction.reacted)} />
      </motion.span>

      <span className="reaction-label">{reaction.label}</span>

      <span className="reaction-count-slot">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={reaction.count}
            className="reaction-count"
            initial={{ opacity: 0, y: -7, scale: 0.85 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 7, scale: 0.85 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
          >
            {reaction.count}
          </motion.span>
        </AnimatePresence>
      </span>
    </motion.button>
  );
}

function parseAuthor(author = "") {
  const match = author.match(/^(.+?)\s*\(([^)]+)\)$/);
  if (!match) return { name: author, email: "" };
  return { name: match[1].trim(), email: match[2].trim() };
}

function getPostReactionTotal(post) {
  return Object.values(post.reactions || {}).reduce((acc, item) => acc + (item.count || 0), 0);
}

function computeEngagementScore(post) {
  const r = post.reactions || {};
  const weighted =
    (r.like?.count || 0) * 1 +
    (r.love?.count || 0) * 1.4 +
    (r.celebrate?.count || 0) * 1.5 +
    (r.insightful?.count || 0) * 2 +
    (r.support?.count || 0) * 1.3 +
    (r.fire?.count || 0) * 1.6;
  const createdMs = post.createdAt ? new Date(post.createdAt).getTime() : Date.now() - 3600000;
  const ageHours = Number.isFinite(createdMs) ? Math.max(0.5, (Date.now() - createdMs) / 3600000) : 12;
  return ((weighted + 1) / Math.pow(ageHours + 2, 0.55)) * 10;
}

export default function MainBoard({
  posts,
  postsTotal = null,
  loadingOlder = false,
  loadOlderPosts,
  postContent,
  setPostContent,
  fileInputRef,
  postImageName,
  setPostImageName,
  postFiles = [],
  setPostFiles,
  publishing = false,
  handleMainBoardPost,
  toggleReaction,
  deletePost,
  role,
  authHeader,
  showToast,
  onOpenAnalytics,
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [sortBy, setSortBy] = useState("latest");
  const [draftCategory, setDraftCategory] = useState(DRAFT_CATEGORIES[0]);
  const [drafting, setDrafting] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");
  const [accountFilter, setAccountFilter] = useState("all");
  const [deletingId, setDeletingId] = useState("");
  const [failedImages, setFailedImages] = useState(() => new Set());
  const filesInputRef = useRef(null);
  const [downloadingKey, setDownloadingKey] = useState("");

  const canPublish = !role || CAN_PUBLISH_ROLES.has(role);
  const isAdmin = role === ROLES.ADMIN;

  useEffect(() => {
    if (!postImageName && previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl("");
    }
  }, [postImageName, previewUrl]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFileChange = (event) => {
    const file = event.target.files?.[0];
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (file) {
      setPostImageName(file.name);
      setPreviewUrl(URL.createObjectURL(file));
    } else {
      setPostImageName("");
      setPreviewUrl("");
    }
  };

  const handleFilesChange = (event) => {
    const picked = Array.from(event.target.files || []);
    event.target.value = "";
    let kept = [...postFiles];
    for (const file of picked) {
      const problem = checkPickedFile(file, {
        count: kept.length,
        total: kept.reduce((sum, item) => sum + item.size, 0),
        maxFiles: 3,
      });
      if (problem) {
        showToast?.(problem);
        continue;
      }
      kept = [...kept, file];
    }
    setPostFiles?.(kept);
  };

  const downloadFile = async (post, file) => {
    const key = `${post.id}-${file.id}`;
    setDownloadingKey(key);
    try {
      await downloadWithAuth(file.url, authHeader, file.name);
    } catch (error) {
      showToast?.(friendlyMessage(error, "Could not download the file."));
    } finally {
      setDownloadingKey("");
    }
  };

  const clearAttachment = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl("");
    setPostImageName("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleDraftWithAi = async () => {
    if (drafting || !authHeader) return;
    setDrafting(true);
    try {
      const response = await fetch("/api/analytics/draft-announcement", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authHeader || {}),
        },
        body: JSON.stringify({
          category: draftCategory,
          topic: postContent.trim().slice(0, 220),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || "Could not generate an announcement draft.");
      }
      if (data.draft) {
        setPostContent(data.draft);
        showToast?.("AI announcement draft ready for review.");
      }
    } catch (err) {
      showToast?.(friendlyMessage(err, "Could not draft announcement."));
    } finally {
      setDrafting(false);
    }
  };

  const handleCopyPost = (body) => {
    navigator.clipboard?.writeText(body).then(
      () => showToast?.("Announcement text copied."),
      () => showToast?.("Could not copy text.")
    );
  };

  const handleDelete = async (postId) => {
    if (!deletePost || deletingId) return;
    setDeletingId(postId);
    try {
      await deletePost(postId);
    } finally {
      setDeletingId("");
    }
  };

  const trendingPostId = useMemo(() => {
    if (posts.length === 0) return "";
    let topId = posts[0].id;
    let topScore = -1;
    for (const post of posts) {
      const score = computeEngagementScore(post);
      if (score > topScore) {
        topScore = score;
        topId = post.id;
      }
    }
    return topId;
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = posts.filter((post) => {
      const matchesRole = roleFilter === "all" || post.roleTag === roleFilter;
      if (!matchesRole) return false;
      if (!query) return true;
      return (
        (post.body || "").toLowerCase().includes(query) ||
        (post.author || "").toLowerCase().includes(query) ||
        (post.roleTag || "").toLowerCase().includes(query)
      );
    });

    if (sortBy === "trending") {
      return [...list].sort((a, b) => computeEngagementScore(b) - computeEngagementScore(a));
    }
    if (sortBy === "reactions") {
      return [...list].sort((a, b) => getPostReactionTotal(b) - getPostReactionTotal(a));
    }
    return list;
  }, [posts, searchQuery, roleFilter, sortBy]);

  const totalBoardReactions = useMemo(
    () => posts.reduce((sum, post) => sum + getPostReactionTotal(post), 0),
    [posts]
  );

  const avgReactionsPerPost = posts.length ? (totalBoardReactions / posts.length).toFixed(1) : "0.0";

  const departmentBreakdown = useMemo(() => {
    const map = new Map();
    for (const post of posts) {
      const dept = post.roleTag || "General";
      const prev = map.get(dept) || { department: dept, posts: 0, reactions: 0 };
      prev.posts += 1;
      prev.reactions += getPostReactionTotal(post);
      map.set(dept, prev);
    }
    return Array.from(map.values()).sort((a, b) => b.posts - a.posts || b.reactions - a.reactions);
  }, [posts]);

  const topDepartment = departmentBreakdown[0]?.department || "—";

  const accountOptions = useMemo(
    () => Array.from(new Set(TOP_HIRED_AGENTS.map((a) => a.account))),
    []
  );

  const visibleLeaderboard = useMemo(() => {
    if (accountFilter === "all") return TOP_HIRED_AGENTS;
    return TOP_HIRED_AGENTS.filter((a) => a.account === accountFilter);
  }, [accountFilter]);

  const maxHires = TOP_HIRED_AGENTS[0].hires;
  const hasFilters = Boolean(searchQuery.trim()) || roleFilter !== "all" || sortBy !== "latest";

  return (
    <section className="main-board-page">
      <div className="main-board-header">
        <div>
          <h1>Company Main Board</h1>
          <p>Department announcements, hiring milestones, and operational updates across OmniWorkforce.</p>
        </div>
        <div className="board-header-actions">
          <div className="board-header-stats">
            <span>
              <strong>{posts.length}</strong> Announcements
            </span>
            <span className="board-stat-sep" aria-hidden="true">·</span>
            <span>
              <strong>{totalBoardReactions}</strong> Reactions
            </span>
          </div>
          {onOpenAnalytics && (
            <button
              type="button"
              className="board-analytics-link"
              onClick={onOpenAnalytics}
            >
              <Icon style={{ width: 14, height: 14 }}>
                <line x1="18" y1="20" x2="18" y2="10" />
                <line x1="12" y1="20" x2="12" y2="4" />
                <line x1="6" y1="20" x2="6" y2="14" />
              </Icon>
              <span>Data &amp; AI Analytics</span>
            </button>
          )}
        </div>
      </div>

      <div className="main-board-layout">
        <div className="main-board-primary">
          {canPublish ? (
            <div className="dash-card board-composer">
              <div className="board-composer-head">
                <div>
                  <h2>Post an Announcement</h2>
                  <span className="board-composer-sub">
                    Publishing as <strong>{role || "Authorized Staff"}</strong> · Press Ctrl+Enter to publish
                  </span>
                </div>
                <span className="board-char-count">{postContent.length}/1000</span>
              </div>

              <div className="board-template-row" role="group" aria-label="Announcement category">
                {DRAFT_CATEGORIES.map((category) => (
                  <button
                    key={category}
                    type="button"
                    className={`board-category-btn ${draftCategory === category ? "active" : ""}`}
                    onClick={() => setDraftCategory(category)}
                  >
                    {category}
                  </button>
                ))}
              </div>

              <textarea
                className="board-composer-textarea"
                placeholder="Share a company-wide update, payroll notice, or recruitment milestone—or enter a brief topic and click Draft with AI..."
                maxLength={1000}
                value={postContent}
                onChange={(event) => setPostContent(event.target.value)}
                onKeyDown={(event) => {
                  if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && postContent.trim()) {
                    event.preventDefault();
                    handleMainBoardPost();
                  }
                }}
              />

              <AnimatePresence initial={false}>
                {previewUrl && (
                  <motion.div
                    className="board-preview-box"
                    initial={{ opacity: 0, y: -6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -6, scale: 0.98 }}
                    transition={{ duration: 0.18, ease: EASE_OUT }}
                  >
                    <img src={previewUrl} alt="Selected attachment preview" referrerPolicy="no-referrer" />
                    <div className="board-preview-meta">
                      <span className="board-preview-name">{postImageName}</span>
                      <button
                        type="button"
                        className="board-preview-remove"
                        onClick={clearAttachment}
                        aria-label="Remove attached image"
                      >
                        <Icon style={{ width: 14, height: 14 }}>
                          <line x1="18" y1="6" x2="6" y2="18" />
                          <line x1="6" y1="6" x2="18" y2="18" />
                        </Icon>
                        <span>Remove</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <input
                type="file"
                className="board-hidden-file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                aria-label="Attach a picture to this announcement"
                ref={fileInputRef}
                onChange={handleFileChange}
              />

              <input
                type="file"
                multiple
                className="board-hidden-file"
                aria-label="Attach files to this announcement"
                ref={filesInputRef}
                onChange={handleFilesChange}
              />

              {postFiles.length > 0 && (
                <ul className="board-file-chips" aria-label="Attached files">
                  {postFiles.map((file, index) => (
                    <li className="board-file-chip" key={`${file.name}-${file.size}-${index}`}>
                      <span className="board-file-badge">{fileBadge(file.name)}</span>
                      <span className="board-file-name" title={file.name}>{file.name}</span>
                      <span className="board-file-size">{formatFileSize(file.size)}</span>
                      <button
                        type="button"
                        className="board-file-remove"
                        aria-label={`Remove ${file.name}`}
                        onClick={() => setPostFiles?.((current) => current.filter((_, i) => i !== index))}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="board-composer-footer">
                <div className="board-composer-left-actions">
                  <button
                    type="button"
                    className="board-attach-btn"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Icon style={{ width: 15, height: 15 }}>
                      <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                      <circle cx="8.5" cy="8.5" r="1.5" />
                      <polyline points="21 15 16 10 5 21" />
                    </Icon>
                    <span>{postImageName ? "Change Image" : "Attach Image"}</span>
                  </button>

                  <button
                    type="button"
                    className="board-attach-btn"
                    onClick={() => filesInputRef.current?.click()}
                    disabled={postFiles.length >= 3}
                    title={`${ATTACH_HINT} Up to 3 files.`}
                  >
                    <Icon style={{ width: 15, height: 15 }}>
                      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                    </Icon>
                    <span>{postFiles.length > 0 ? `Files (${postFiles.length}/3)` : "Attach File"}</span>
                  </button>

                  {authHeader && (
                    <button
                      type="button"
                      className="board-ai-draft-btn"
                      disabled={drafting}
                      onClick={handleDraftWithAi}
                    >
                      <Icon style={{ width: 15, height: 15 }}>
                        <rect x="3" y="11" width="18" height="10" rx="2" />
                        <circle cx="12" cy="5" r="2" />
                        <path d="M12 7v4" />
                      </Icon>
                      <span>{drafting ? "Drafting…" : "Draft with AI"}</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  className="btn-primary board-publish-btn"
                  disabled={!postContent.trim() || publishing}
                  onClick={handleMainBoardPost}
                >
                  <Icon style={{ width: 15, height: 15 }}>
                    <line x1="22" y1="2" x2="11" y2="13" />
                    <polygon points="22 2 15 22 11 13 2 9 22 2" />
                  </Icon>
                  <span>{publishing ? "Publishing…" : "Publish Announcement"}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="board-readonly-note">
              You are viewing the live company feed as <strong>{role}</strong>. Announcements are published by Admin Office, Recruiters &amp; HR, and Payroll Officers.
            </div>
          )}

          <div className="board-feed-controls">
            <div className="board-filter-tabs" role="tablist" aria-label="Filter announcements by department">
              {FEED_FILTERS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={roleFilter === tab.id}
                  className={`board-filter-tab ${roleFilter === tab.id ? "active" : ""}`}
                  onClick={() => setRoleFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="board-feed-right-controls">
              <select
                className="board-sort-select"
                aria-label="Sort announcements"
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value)}
              >
                <option value="latest">Sort: Latest</option>
                <option value="trending">Sort: Trending Algorithm</option>
                <option value="reactions">Sort: Most Reacted</option>
              </select>

              <div className="board-search-wrap">
                <span className="board-search-icon" aria-hidden="true">
                  <Icon style={{ width: 15, height: 15 }}>
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </Icon>
                </span>
                <input
                  type="search"
                  className="board-search-input"
                  placeholder="Search announcements..."
                  aria-label="Search announcements"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
              </div>

              {hasFilters && (
                <button
                  type="button"
                  className="board-reset-btn"
                  onClick={() => {
                    setSearchQuery("");
                    setRoleFilter("all");
                    setSortBy("latest");
                  }}
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          <div className="board-feed-list">
            <AnimatePresence mode="popLayout" initial={false}>
              {filteredPosts.length === 0 ? (
                <motion.div
                  key="empty-board"
                  className="dash-card board-empty-state"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2, ease: EASE_OUT }}
                >
                  <div className="board-empty-icon" aria-hidden="true">
                    <Icon style={{ width: 22, height: 22 }}>
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </Icon>
                  </div>
                  <h3>No matching announcements</h3>
                  <p>Try clearing your filter or publish the first announcement for this department.</p>
                  {hasFilters && (
                    <button
                      type="button"
                      className="board-attach-btn"
                      style={{ marginTop: 12 }}
                      onClick={() => {
                        setSearchQuery("");
                        setRoleFilter("all");
                        setSortBy("latest");
                      }}
                    >
                      Clear Filters
                    </button>
                  )}
                </motion.div>
              ) : (
                filteredPosts.map((post, index) => {
                  const { name, email } = parseAuthor(post.author);
                  const isTopTrending = post.id === trendingPostId && getPostReactionTotal(post) > 0;
                  return (
                    <motion.article
                      layout="position"
                      className="post-card"
                      key={post.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.22, delay: Math.min(index * 0.035, 0.16), ease: EASE_OUT }}
                    >
                      <header className="post-header">
                        <div className="post-author-info">
                          <div className="post-avatar" aria-hidden="true">
                            <HumanAvatar name={email || name} />
                          </div>
                          <div className="post-author-meta">
                            <div className="post-author-line">
                              <span className="post-author-name">{name}</span>
                              {email && <span className="post-author-email">{email}</span>}
                            </div>
                            <div className="post-subline">
                              <span className="post-role-text">{post.roleTag}</span>
                              <span aria-hidden="true">·</span>
                              <time className="post-time">{post.time}</time>
                              {isTopTrending && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="post-trending-text">Top Trending</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="post-header-tools">
                          <button
                            type="button"
                            className="post-util-btn"
                            title="Copy announcement text"
                            aria-label="Copy announcement text"
                            onClick={() => handleCopyPost(post.body)}
                          >
                            Copy
                          </button>
                          {isAdmin && deletePost && (
                            <button
                              type="button"
                              className="post-util-btn danger"
                              disabled={deletingId === post.id}
                              onClick={() => handleDelete(post.id)}
                            >
                              {deletingId === post.id ? "Removing…" : "Delete"}
                            </button>
                          )}
                        </div>
                      </header>

                      <div className="post-body">{post.body}</div>

                      {post.image && (
                        <div className="post-image-container">
                          {failedImages.has(post.id) ? (
                            <div
                              style={{
                                padding: "24px 16px",
                                textAlign: "center",
                                color: "var(--text-muted)",
                                fontSize: "0.8rem",
                                background: "#f8fafc",
                              }}
                            >
                              Attachment image unavailable
                            </div>
                          ) : (
                            <AuthImage
                              src={post.image}
                              authHeader={authHeader}
                              alt="Announcement attachment"
                              onFailed={() =>
                                setFailedImages((prev) => {
                                  const next = new Set(prev);
                                  next.add(post.id);
                                  return next;
                                })
                              }
                            />
                          )}
                        </div>
                      )}

                      {post.attachments?.length > 0 && (
                        <ul className="post-files" aria-label="Attached files">
                          {post.attachments.map((file) => (
                            <li key={file.id}>
                              <button
                                type="button"
                                className="post-file-btn"
                                disabled={downloadingKey === `${post.id}-${file.id}`}
                                onClick={() => downloadFile(post, file)}
                                title={`Download ${file.name}`}
                              >
                                <span className="board-file-badge">{fileBadge(file.name)}</span>
                                <span className="board-file-name">{file.name}</span>
                                <span className="board-file-size">{formatFileSize(file.size)}</span>
                                <span className="post-file-action">
                                  {downloadingKey === `${post.id}-${file.id}` ? "Downloading…" : "Download"}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}

                      <footer className="post-reactions" aria-label="Post reactions">
                        {Object.entries(post.reactions).map(([key, reaction]) => (
                          <AnimatedReactionButton
                            key={key}
                            type={key}
                            reaction={reaction}
                            onToggle={() => toggleReaction(post.id, key)}
                          />
                        ))}
                      </footer>
                    </motion.article>
                  );
                })
              )}
            </AnimatePresence>
            {Number.isFinite(postsTotal) && postsTotal > posts.length && (
              <div className="board-older" role="note">
                <span>Showing the newest {posts.length.toLocaleString()} of {postsTotal.toLocaleString()} posts.</span>{" "}
                <button type="button" className="admin-secondary-btn" onClick={loadOlderPosts} disabled={loadingOlder}>
                  {loadingOlder ? "Loading…" : "Show older posts"}
                </button>
              </div>
            )}
          </div>
        </div>

        <aside className="main-board-sidebar">
          {departmentBreakdown.length > 0 && (
            <div className="dash-card board-dept-card">
              <div className="board-side-head">
                <h3>Department Activity</h3>
                <p>Click a department to filter feed</p>
              </div>
              <div className="board-dept-list">
                {departmentBreakdown.map((dept) => {
                  const pct = posts.length ? Math.round((dept.posts / posts.length) * 100) : 0;
                  const active = roleFilter === dept.department;
                  return (
                    <button
                      key={dept.department}
                      type="button"
                      className={`board-dept-row ${active ? "active" : ""}`}
                      onClick={() => setRoleFilter((prev) => (prev === dept.department ? "all" : dept.department))}
                    >
                      <div className="board-dept-row-top">
                        <strong>{dept.department}</strong>
                        <span>{dept.posts} posts · {dept.reactions} react</span>
                      </div>
                      <div className="leaderboard-bar-track" aria-hidden="true">
                        <AnimatedBarFill className="leaderboard-bar-fill tier-default" percent={pct} delay={0.05} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="dash-card leaderboard-card">
            <div className="leaderboard-head">
              <div className="leaderboard-icon-tile" aria-hidden="true">
                <Icon style={{ width: 18, height: 18 }}>
                  <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
                  <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
                  <path d="M4 22h16" />
                  <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
                  <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
                  <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
                </Icon>
              </div>
              <div>
                <h3>Top Hired Agents</h3>
                <p>Monthly referral leaderboard</p>
              </div>
            </div>

            <div className="leaderboard-filter-wrap">
              <select
                className="board-sort-select"
                style={{ width: "100%" }}
                aria-label="Filter leaderboard by account"
                value={accountFilter}
                onChange={(event) => setAccountFilter(event.target.value)}
              >
                <option value="all">All BPO Accounts</option>
                {accountOptions.map((account) => (
                  <option key={account} value={account}>
                    {account}
                  </option>
                ))}
              </select>
            </div>

            <div className="leaderboard-list">
              {visibleLeaderboard.map((agent, index) => {
                const widthPercent = Math.round((agent.hires / maxHires) * 100);
                return (
                  <div className="leaderboard-item" key={agent.rank}>
                    <div className="leaderboard-item-top">
                      <span className={`hunter-rank tier-${agent.tier}`}>{agent.rank}</span>
                      <span className="hunter-avatar" aria-hidden="true">
                        <HumanAvatar name={agent.name} />
                      </span>
                      <div className="hunter-info">
                        <div className="hunter-name">{agent.name}</div>
                        <div className="hunter-account">{agent.account}</div>
                      </div>
                      <div className="hunter-hires-col">
                        <strong>{agent.hires}</strong>
                        <span>hires</span>
                      </div>
                    </div>
                    <div className="leaderboard-bar-track" aria-hidden="true">
                      <AnimatedBarFill
                        className={`leaderboard-bar-fill tier-${agent.tier}`}
                        percent={widthPercent}
                        delay={0.08 + index * 0.05}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
