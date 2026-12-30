// The phone pages' top bar (option A from the canvas): a violet "‹ Home" back link on the left
// that names where it goes, the page name centered, the page's own actions on the right.
// Styles: .u-nav / .u-back in ui.css.
import { back } from './pageSlide';

// Going back slides the page off to the right (pageSlide.js).
export function BackLink({ label = 'Home', onClick }) {
  return (
    <button type="button" className="u-back" aria-label={`Back to ${label}`} onClick={back(onClick)}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
      <span>{label}</span>
    </button>
  );
}

export default function NavBar({ back, backLabel, title, children, className = '', ...rest }) {
  return (
    <div className={`u-nav ${className}`.trim()} {...rest}>
      <div className="u-nav-l">{back && <BackLink label={backLabel} onClick={back} />}</div>
      <h2>{title}</h2>
      <div className="u-nav-r">{children}</div>
    </div>
  );
}
