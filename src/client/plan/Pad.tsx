/** A lily pad: the check mark of the plan, and the number of a BIG 3 task. */
const outline = "M12 12 18.4 5.6A9 9 0 1 1 12 3Z";

export type PadLook = "open" | "doing" | "done" | "number" | "current";

export const Pad = ({
  look,
  size = 24,
  number,
}: {
  look: PadLook;
  size?: number;
  number?: number;
}) => (
  <svg
    className={`plan-pad is-${look}`}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path d={outline} strokeLinejoin="round" />
    {number !== undefined && (
      <text x="11" y="17.7" textAnchor="middle" fontSize="9" fontWeight="700">
        {number}
      </text>
    )}
  </svg>
);
