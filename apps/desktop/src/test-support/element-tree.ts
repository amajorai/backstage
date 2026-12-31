/**
 * Runs a component once without a DOM and finds elements in what it returned,
 * so a test can call a button's `onClick`. Effects do not run and a state
 * change after the render does nothing.
 */
import {
  Children,
  createElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";

type Props = Record<string, unknown>;

/** What `render` returns; it may call a component function with hooks. */
export function renderOnce(render: () => ReactNode): ReactNode {
  const returned: ReactNode[] = [];
  const Probe = () => {
    returned.push(render());
    return null;
  };
  renderToStaticMarkup(createElement(Probe));
  return returned[0];
}

/** The first element, outermost first, whose props pass `matches`. */
export function findElement(
  node: ReactNode,
  matches: (props: Props) => boolean
): ReactElement<Props> | null {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<Props>(child)) {
      continue;
    }
    const found = matches(child.props)
      ? child
      : findElement(child.props.children as ReactNode, matches);
    if (found) {
      return found;
    }
  }
  return null;
}
