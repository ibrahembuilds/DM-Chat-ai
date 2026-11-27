import { Suspense } from "react";
import { Widget } from "./widget";

// The page that lives inside the website widget's iframe.
export default function WidgetPage() {
  return (
    <Suspense>
      <Widget />
    </Suspense>
  );
}
