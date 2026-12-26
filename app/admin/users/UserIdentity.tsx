"use client";

import { Avatar } from "antd";

import "./UserIdentity.css";

export function Identity({
  user,
}: {
  user: { id: string; username: string; avatar?: string };
}) {
  return (
    <div className="userIdentity">
      {user.avatar !== undefined && (
        <span className="userAvatar" aria-hidden="true">
          <Avatar size={36}>{user.username[0]?.toUpperCase()}</Avatar>
          {/^https?:\/\//i.test(user.avatar) && (
            <img
              src={user.avatar}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={(event) => {
                event.currentTarget.hidden = true;
              }}
            />
          )}
        </span>
      )}
      <div>
        <strong>{user.username}</strong>
        <small>ID：{user.id}</small>
      </div>
    </div>
  );
}
