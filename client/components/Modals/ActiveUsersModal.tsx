"use client";

import { Eye, EyeOff, Pencil } from "lucide-react";
import { Window } from "@/components/Common/Window";
import ui from "@/components/Common/Window.module.css";
import { useBoardStore } from "@/store/boardStore";
import type { PresenceUser } from "@shared/types";
import styles from "./ActiveUsersModal.module.css";

type Props = {
  onClose: () => void;
  presenceUsers: PresenceUser[];
  currentUserName: string;
  onRename: () => void;
};

/** Everybody who is on the board now. Following somebody moves your view along with theirs. */
export function ActiveUsersModal({ onClose, presenceUsers, currentUserName, onRename }: Props) {
  const selfId = useBoardStore((state) => state.currentUserId);
  const followingId = useBoardStore((state) => state.followingUserId);
  const setFollowingId = useBoardStore((state) => state.setFollowingUserId);

  const others = [...new Map(presenceUsers.filter(({ userId }) => userId && userId !== selfId).map((user) => [user.userId, user])).values()];
  const self = presenceUsers.find(({ userId }) => userId === selfId);

  return (
    <Window title="On this board" width={360} place="corner" onClose={onClose}>
      <ul className={styles.people}>
        <li>
          <Avatar name={currentUserName || "You"} color={self?.color} />
          <span className={styles.name}>{currentUserName || "You"} <small>(you)</small></span>
          <button type="button" className={styles.action} onClick={() => { onClose(); onRename(); }}><Pencil size={15} /> Rename</button>
        </li>
        {others.map(({ userId, name, color }) => {
          const isFollowed = followingId === userId;
          const shown = name || "Guest";
          return (
            <li key={userId}>
              <Avatar name={shown} color={color} />
              <span className={styles.name} title={shown}>{shown}</span>
              <button type="button" className={styles.action} aria-pressed={isFollowed} aria-label={`${isFollowed ? "Stop following" : "Follow"} ${shown}`}
                onClick={() => setFollowingId(isFollowed ? null : userId)}>
                {isFollowed ? <><EyeOff size={15} /> Stop</> : <><Eye size={15} /> Follow</>}
              </button>
            </li>
          );
        })}
      </ul>
      <p className={ui.hint}>{others.length ? "Follow somebody to see what they are looking at." : "Nobody else is here yet. Share the board to invite people."}</p>
    </Window>
  );
}

function Avatar({ name, color = "#6431f5" }: { name: string; color?: string }) {
  return <span className={styles.avatar} style={{ background: color }} aria-hidden="true">{(Array.from(name.trim())[0] ?? "?").toUpperCase()}</span>;
}
