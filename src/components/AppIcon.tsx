export function AppIcon({
  icon,
  name,
  size = 24,
  className = "",
}: {
  icon: string | null | undefined;
  name: string;
  size?: number;
  className?: string;
}) {
  if (icon) {
    return (
      <img
        src={`data:image/png;base64,${icon}`}
        alt=""
        width={size}
        height={size}
        className={`rounded-[6px] ${className}`}
        style={{ width: size, height: size }}
        draggable={false}
      />
    );
  }
  return (
    <div
      className={`flex items-center justify-center rounded-[6px] bg-[var(--line)] text-[var(--mist)] font-semibold ${className}`}
      style={{ width: size, height: size, fontSize: size * 0.45 }}
    >
      {name.charAt(0).toUpperCase()}
    </div>
  );
}
