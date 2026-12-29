import { redirect } from "next/navigation";

/** A board needs an id. Boards are created and opened from the home page. */
export default function BoardIndexPage() {
  redirect("/");
}
