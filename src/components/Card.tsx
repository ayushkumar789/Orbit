import { motion } from "framer-motion";
import type { ReactNode } from "react";

export const cardEnter = {
  hidden: { opacity: 0, y: 16 },
  show: {
    opacity: 1,
    y: 0,
    transition: { type: "spring", stiffness: 260, damping: 26 } as const,
  },
};

export const gridStagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.065 } },
};

export function Card({
  children,
  className = "",
  hover = false,
  onClick,
}: {
  children: ReactNode;
  className?: string;
  hover?: boolean;
  onClick?: () => void;
}) {
  return (
    <motion.div
      variants={cardEnter}
      onClick={onClick}
      className={`card ${hover ? "card-hover cursor-pointer" : ""} ${className}`}
    >
      {children}
    </motion.div>
  );
}

export function CardLabel({ children }: { children: ReactNode }) {
  return (
    <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--mist)]">
      {children}
    </div>
  );
}
