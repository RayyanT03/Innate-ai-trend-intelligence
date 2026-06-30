import MaterialIcon from "@/components/shared/MaterialIcon";

interface EditButtonProps {
  label?: string;
  className?: string;
  onClick?: () => void;
}

export default function EditButton({
  label = "Edit",
  className = "",
  onClick,
}: EditButtonProps) {
  return (
    <button
      onClick={onClick}
      className={`edit-btn ${className}`}
    >
      {label} <MaterialIcon name="edit_note" className="text-lg" />
    </button>
  );
}
