// Small helpers for marking required fields and showing an error under one field.

/** Red asterisk after a required field's label. Screen readers get aria-required on the input instead. */
export function RequiredMark() {
  return (
    <span aria-hidden="true" className="text-destructive">
      {" "}*
    </span>
  )
}

/** Error text shown directly under a field. Link it to the input with aria-describedby={id}. */
export function FieldError({
  id,
  message,
}: {
  id: string
  message: string | null | undefined
}) {
  if (!message) return null
  return (
    <p id={id} role="alert" className="text-xs font-medium text-destructive">
      {message}
    </p>
  )
}
