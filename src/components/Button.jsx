export default function Button({ className = '', type = 'button', ...props }) {
  return (
    <button
      type={type}
      className={`min-h-11 rounded-md bg-accent px-4 font-medium text-white hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
      {...props}
    />
  )
}
