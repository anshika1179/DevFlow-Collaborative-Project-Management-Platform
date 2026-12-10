import { useEffect, useState } from 'react';

const DEFAULT_SESSION_USER = { id: 'user-alice', name: 'Alice Chen', role: 'MEMBER' };

export default function CommentsPanel({
  taskId = 'demo-task-1',
  authToken = '',
  apiBaseUrl = '/api',
  currentUser = DEFAULT_SESSION_USER
}) {
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [newContent, setNewContent] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editContent, setEditContent] = useState('');
  const [error, setError] = useState('');

  function getAuthHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }
    return headers;
  }

  useEffect(() => {
    if (!taskId || !authToken) return;
    let cancelled = false;
    async function loadComments() {
      setLoading(true);
      setError('');
      try {
        const res = await fetch(`${apiBaseUrl}/tasks/${taskId}/comments`, {
          headers: getAuthHeaders()
        });
        const payload = await res.json();
        if (!res.ok) {
          throw new Error(payload.message || 'Failed to load comments');
        }
        if (!cancelled) {
          setComments(payload.data || []);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    loadComments();
    return () => {
      cancelled = true;
    };
  }, [taskId, authToken, apiBaseUrl]);

  async function handleAddComment(e) {
    e.preventDefault();
    const trimmed = newContent.trim();
    if (!trimmed) {
      setError('Comment cannot be empty.');
      return;
    }
    setError('');
    try {
      const res = await fetch(`${apiBaseUrl}/tasks/${taskId}/comments`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ content: trimmed })
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.message || 'Failed to post comment');
      }
      setComments((prev) => [...prev, payload.data]);
      setNewContent('');
    } catch (err) {
      setError(err.message);
    }
  }

  function startEdit(comment) {
    setError('');
    setEditingId(comment.id);
    setEditContent(comment.content || '');
  }

  function cancelEdit() {
    setEditingId(null);
    setEditContent('');
    setError('');
  }

  async function saveEdit(commentId) {
    const trimmed = editContent.trim();
    if (!trimmed) {
      setError('Edited comment cannot be empty.');
      return;
    }
    setError('');
    try {
      const res = await fetch(`${apiBaseUrl}/comments/${commentId}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ content: trimmed })
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.message || 'Failed to update comment');
      }
      setComments((prev) => prev.map((c) => (c.id === commentId ? payload.data : c)));
      setEditingId(null);
      setEditContent('');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(comment) {
    const canDelete = comment.authorId === currentUser.id || currentUser.role === 'ADMIN';
    if (!canDelete || comment.deletedAt) return;
    setError('');
    try {
      const res = await fetch(`${apiBaseUrl}/comments/${comment.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.message || 'Failed to delete comment');
      }
      setComments((prev) =>
        prev.map((c) =>
          c.id === comment.id
            ? {
                ...c,
                content: null,
                deletedAt: payload.data.deletedAt,
                deletedById: payload.data.deletedById
              }
            : c
        )
      );
      if (editingId === comment.id) {
        cancelEdit();
      }
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="comments-panel" aria-label="Task Comments">
      <div className="comments-header">
        <div>
          <p className="eyebrow">TASK DISCUSSION · #61</p>
          <h2>Comments &amp; Moderation</h2>
        </div>
        <span className="user-switcher">
          Signed in as: <strong>{currentUser.name}</strong> ({currentUser.role})
        </span>
      </div>

      {error && <p className="comment-error" role="alert">{error}</p>}
      {loading && <p className="comment-time">Loading comments...</p>}

      <div className="comments-list">
        {comments.map((comment) => {
          const isAuthor = comment.authorId === currentUser.id;
          const isAdmin = currentUser.role === 'ADMIN';
          const canEdit = isAuthor && !comment.deletedAt;
          const canDelete = (isAuthor || isAdmin) && !comment.deletedAt;
          const authorDisplay = comment.author?.name || comment.authorName || comment.authorId;

          return (
            <article
              key={comment.id}
              className={`comment-card ${comment.deletedAt ? 'is-deleted' : ''}`}
            >
              <div className="comment-meta">
                <strong>{authorDisplay}</strong>
                <span className="comment-time">
                  {new Date(comment.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  {comment.editedAt && !comment.deletedAt && (
                    <em className="edited-badge"> (edited)</em>
                  )}
                </span>
              </div>

              {comment.deletedAt ? (
                <p className="deleted-notice">
                  Comment deleted (audit record preserved)
                </p>
              ) : editingId === comment.id ? (
                <div className="edit-form">
                  <textarea
                    aria-label="Edit comment"
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    rows={2}
                  />
                  <div className="comment-actions">
                    <button type="button" className="primary-btn" onClick={() => saveEdit(comment.id)}>
                      Save
                    </button>
                    <button type="button" className="secondary-btn" onClick={cancelEdit}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <p className="comment-body">{comment.content}</p>
              )}

              {!comment.deletedAt && editingId !== comment.id && (canEdit || canDelete) && (
                <div className="comment-actions">
                  {canEdit && (
                    <button type="button" className="link-btn" onClick={() => startEdit(comment)}>
                      Edit
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      className="link-btn danger"
                      onClick={() => handleDelete(comment)}
                    >
                      {isAdmin && !isAuthor ? 'Moderate Delete' : 'Delete'}
                    </button>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      <form className="comment-form" onSubmit={handleAddComment}>
        <textarea
          aria-label="New comment"
          placeholder="Write a comment..."
          value={newContent}
          onChange={(e) => setNewContent(e.target.value)}
          rows={2}
        />
        <button type="submit" className="primary-btn">
          Post Comment
        </button>
      </form>
    </section>
  );
}
