import { api } from "../../lib/api";
import type { Thing } from "../../lib/things";
import { ask, forgetProject, loadEverywhere, report, switchProject } from "../../state/actions";
import { get, set } from "../../state/store";

/** Rename, copy and delete for one thing in "My things". */

const readProjects = async () => set({ projects: await api.listProjects() });

export async function renameThing({ project, name }: Thing) {
  const answer = await ask({
    title: `Rename ${name}`,
    input: { label: "Name", value: name },
    actions: [{ id: "rename", label: "Rename", kind: "primary" }],
  });
  const next = answer?.value.trim();
  if (!next || next === name) return;
  try {
    await api.renameThing(project, next);
    await readProjects();
  } catch (e) {
    report(e);
  }
}

/** The number of the copy's project, or null when none was made. */
export async function copyThing({ project, name }: Thing): Promise<number | null> {
  try {
    const copy = await api.copyThing(project, `${name} copy`);
    await readProjects();
    return copy.id;
  } catch (e) {
    report(e);
    return null;
  }
}

/**
 * Asks first. `folder`: it stands in the app's own home, so it goes to the
 * Recycle Bin. Otherwise it is only taken off the list. True when it is gone.
 */
export async function deleteThing({ project, name }: Thing, folder: boolean): Promise<boolean> {
  if (!folder) {
    await forgetProject(project, name, true);
    return !get().projects.some((p) => p.id === project);
  }
  const answer = await ask({
    title: `Delete ${name}?`,
    body: "Its folder goes to the Recycle Bin, where you can get the files back. Its saved scores and what you said to the cat about it are deleted.",
    actions: [{ id: "delete", label: "Delete", kind: "danger" }],
  });
  if (!answer) return false;
  try {
    // Nothing may still be open there.
    if (get().project?.id === project && !(await switchProject(api.openChats, { stay: true })))
      return false;
    await api.deleteThing(project);
    await readProjects();
    void loadEverywhere();
    return true;
  } catch (e) {
    report(e);
    return false;
  }
}
