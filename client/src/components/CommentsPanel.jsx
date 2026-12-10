import { useState } from 'react';

const DEMO_USERS = [
  { id: 'user-alice', name: 'Alice Chen', role: 'MEMBER' },
  { id: 'user-bob', name: 'Bob Patel', role: 'MEMBER' },
  { id: 'user-carol', name: 'Carol Vance', role: 'ADMIN' }
];

const INITIAL_COMMENTS = [
  {
    id: 'c-1',
    authorId: 'user-alice',
    authorName: 'Alice Chen',
    content: 'Initial API contract for task comments is ready for review.',
    createdAt: '2026-12-10T09:15:00.000Z',
    editedAt: null,
    deletedAt: null,
    deletedByName: null
  },
  {
    id: 'c-2',
    authorId: 'user-bob',
    authorName: 'Bob Patel',
    content: 'Looks good! Let us make sure tenant isolation is enforced on every route.',
    createdAt: '2026-12-10T09:22:00.000Z',
    editedAt: null,
    deletedAt: null,
    deletedByName: null
  }
];

export default function CommentsPanel() {
  const [currentUserId, setCurrentUserId] = useState(DEMO_USERS[0].id);
  const [comments, setComments] = useState(INITIAL_COMMENTS);
  const [newContent, setNewContent] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editContent, setEditContent] = useState('');
  const [error, setError] = useState('');

  const currentUser = DEMO_USERS.find((u) => u.id === currentUserId) || DEMO_USERS[0];

  function handleAddComment(e) {
    e.preventDefault();
    const trimmed = newContent.trim();
    if (!trimmed) {
      setError('Comment cannot be empty.');
      return;
    }
    setError('');
    setComments((prev) => [
      ...prev,
      {
        id: `c-${Date.now()}`,
        authorId: currentUser.id,
        authorName: currentUser.name,
        content: trimmed,
        createdAt: new Date().toISOString(),
        editedAt: null,
        deletedAt: null,
        deletedByName: null
      }
    ]);
    setNewContent('');
  }

  function startEdit(comment) {
    setError('');
    setEditingId(comment.id);
    setEditContent(comment.content);
  }

  function cancelEdit() {
    setEditingId(null);
    setEditContent('');
    setError('');
  }

  function saveEdit(commentId) {
    const trimmed = editContent.trim();
    if (!trimmed) {
      setError('Edited comment cannot be empty.');
      return;
    }
    setError('');
    setComments((prev) =>
      prev.map((c) =>
        c.id === commentId && c.authorId === currentUser.id && !c.deletedAt
          ? { ...c, content: trimmed, editedAt: new Date().toISOString() }
          : c
      )
    );
    setEditingId(null);
    setEditContent('');
  }

  function handleDelete(comment) {
    const canDelete = comment.authorId === currentUser.id || currentUser.role === 'ADMIN';
    if (!canDelete || comment.deletedAt) return;
    setError('');
    setComments((prev) =>
      prev.map((c) =>
        c.id === comment.id
          ? {
              ...c,
              content: null,
              deletedAt: new Date().toISOString(),
              deletedByName: currentUser.name
            }
          : c
      )
    );
    if (editingId === comment.id) {
      cancelEdit();
    }
  }

  return (
    <section className="comments-panel" aria-label="Task Comments">
      <div className="comments-header">
        <div>
          <p className="eyebrow">TASK DISCUSSION · #61</p>
          <h2>Comments &amp; Moderation</h2>
        </div>
        <label className="user-switcher">
          <span>Acting as:</span>
          <select
            aria-label="Acting as user"
            value={currentUserId}
            onChange={(e) => {
              setCurrentUserId(e.target.value);
              cancelEdit();
            }}
          >
            {DEMO_USERS.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.role})
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <p className="comment-error" role="alert">{error}</p>}

      <div className="comments-list">
        {comments.map((comment) => {
          const isAuthor = comment.authorId === currentUser.id;
          const isAdmin = currentUser.role === 'ADMIN';
          const canEdit = isAuthor && !comment.deletedAt;
          const canDelete = (isAuthor || isAdmin) && !comment.deletedAt;

          return (
            <article
              key={comment.id}
              className={`comment-card ${comment.deletedAt ? 'is-deleted' : ''}`}
            >
              <div className="comment-meta">
                <strong>{comment.authorName}</strong>
                <span className="comment-time">
                  {new Date(comment.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  {comment.editedAt && !comment.deletedAt && (
                    <em className="edited-badge"> (edited)</em>
                  )}
                </span>
              </div>

              {comment.deletedAt ? (
                <p className="deleted-notice">
                  Comment deleted by {comment.deletedByName} (audit record preserved)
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
