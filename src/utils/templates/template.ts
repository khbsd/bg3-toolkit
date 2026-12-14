import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";

import { consoleWebviewLog } from "../../webview/console";
import { getConf } from "../config";
import { getModPath } from "../file";
import { getModInfo, getSeVersion, ModOption } from "../mod_info";
import { Handle, Uuid } from "../uuid_handle";
import {
  getDisplayLanguageName,
  getWorkspacePath,
  isMacOs,
  wvErrLog,
} from "../ws";
import { generateDds } from "./dds";

const templatesPath: string = path.resolve(
  __dirname,
  "..",
  "..",
  "..",
  "src",
  "utils",
  "templates",
  "files",
);

export const linkPaths: string[] = [
  path.join("Generated", "Public"),
  "Mods",
  "Public",
];

export type OptionPrompt = {
  category: string;
  prompt: string;
};
const optionPrompts: OptionPrompt[] = [
  {
    category: ModOption[ModOption.assets],
    prompt: "will this mod add custom assets?",
  },
  {
    category: ModOption[ModOption.items],
    prompt: "will this mod add custom items?",
  },
  {
    category: ModOption[ModOption.scripting],
    prompt: "will this mod use script extender scripting?",
  },
  {
    category: ModOption[ModOption.symlinks],
    prompt: "will this mod use symlinks to hotload files?",
  },
];

const modFiles: TemplateFile[] = [
  {
    path: "Localization/${language}/${name}_Loca.xml",
    content: path.join(templatesPath, "loca_xml.txt"),
  },
  {
    path: "Mods/${name}/meta.lsx",
    content: path.join(templatesPath, "meta_lsx.txt"),
  },
];

const itemDds: TemplateDds[] = [
  { width: 380, path: "Public/Game/GUI/Assets/Tooltips/Icons/abilities.dds" },
  { width: 380, path: "Public/Game/GUI/Assets/Tooltips/ItemIcons/icons.dds" },
  {
    width: 144,
    path: "Public/Game/GUI/Assets/ControllerUIicons/skills_png/abilities.dds",
  },
  {
    width: 144,
    path: "Public/Game/GUI/Assets/ControllerUIicons/items_png/items.dds",
  },
  {
    width: 256,
    height: 64,
    path: "Public/${name}/Assets/Textures/Icons/${name}_Icons.dds",
  },
];
const itemFiles: TemplateFile[] = [
  {
    path: "Public/${name}/Content/UI/[PAK]_UI/_merged.lsx",
    content: path.join(templatesPath, "_merged_lsf.txt"),
  },
  {
    path: "Public/${name}/GUI/Icons_Items.lsx",
    content: path.join(templatesPath, "icons_items_lsx.txt"),
  },
  {
    path: "Public/${name}/RootTemplates/${name}.lsx",
    content: path.join(templatesPath, "root_template_lsf.txt"),
  },
  {
    path: "Public/${name}/Stats/Generated/Data/${name}_Stats.txt",
    content: "",
  },
  { path: "Public/${name}/Stats/Generated/TreasureTable.txt", content: "" },
];

const scriptFiles: TemplateFile[] = [
  {
    path: "Mods/${name}/ScriptExtender/Config.json",
    content: path.join(templatesPath, "config_json.txt"),
  },
  {
    path: "Mods/${name}/ScriptExtender/Lua/BootstrapClient.lua",
    content: "",
  },
  {
    path: "Mods/${name}/ScriptExtender/Lua/BootstrapServer.lua",
    content: "",
  },
  { path: "Mods/${name}/ScriptExtender/Lua/Server/${name}.lua", content: "" },
];

// TODO: change from string[] to TemplateFolder[]
const assetPaths: TemplateFolder[] = [
  { path: "Generated/Public/${name}/Assets/DDS" },
  { path: "Generated/Public/${name}/Assets/GR2" },
  { path: "Public/${name}/Content/Assets/Characters/[PAK]_Armor/Materials" },
  { path: "Public/${name}/Content/Assets/Characters/[PAK]_Armor/Meshes" },
  { path: "Public/${name}/Content/Assets/Characters/[PAK]_Armor/Textures" },
];

export interface TemplateFolder {
  path: string;
}

export class TemplateFolder {
  name?: string;
  path: string;
  stats?: fs.Stats | undefined = undefined;

  constructor(tf: TemplateFolder) {
    this.name = path.basename(tf.path);
    this.path = tf.path;
    try {
      this.stats = fs.statSync(this.path);
    } catch (err) {}
  }
}

export interface TemplateFile {
  path: string;
  content: string;
}

export class TemplateFile extends TemplateFolder {
  content: string;

  constructor(tf: TemplateFile) {
    super({ path: tf.path });
    this.content = tf.content ?? "";
  }
}

export interface TemplateDds {
  width: number;
  height?: number;
}

export class TemplateDds extends TemplateFolder {
  width: number;
  height?: number;

  constructor(td: TemplateDds) {
    super({ path: td.path });
    this.width = td.width;
    if (td.height === undefined) {
      this.height = this.width;
    }
  }
}

export class ModOptions {
  name: string;
  author: string;
  folder?: string;
  wsPath?: string;
  assets?: boolean;
  items?: boolean;
  scripting?: boolean;
  modUuid?: string;
  iconUuid?: string;
  preexists?: boolean;
  symlinks?: boolean;

  constructor(opts: ModOptions) {
    this.name = opts.name;
    this.author = opts.author;
    const uuid = new Uuid();

    for (const attr of Object.keys(opts)) {
      const key = attr as keyof typeof opts;
      if (
        this.hasOwnProperty(key) &&
        opts[key] !== undefined &&
        this[key] === undefined
      ) {
        Reflect.set(this, key, opts[key]);
        consoleWebviewLog("set", key, "to", opts[key]);
      }
    }

    this.modUuid = this.modUuid ?? uuid.get();
    this.iconUuid = this.iconUuid ?? uuid.get();
  }
}

export class ModTemplate extends ModOptions {
  // the two vars from ModOptions that need to be defined
  wsPath: string;
  folder: string;
  initHandle: string;
  language: string;

  // latest version as of typing this, but is dynamically updated when calling
  // this.getSeVersion()
  seVersion: number = 33;

  modFiles: TemplateFile[] = [];
  modImages: TemplateDds[] = [];
  modPaths: TemplateFolder[] = [];

  constructor(opts: ModOptions) {
    super({ name: opts.name, author: opts.author });
    this.author = opts.author;
    this.name = opts.name;
    this.folder = this.name.replaceAll(" ", "");

    for (const attr of Object.keys(opts)) {
      const key = attr as keyof typeof opts;
      if (
        this.hasOwnProperty(key) &&
        opts[key] !== undefined &&
        this[key] === undefined
      ) {
        Reflect.set(this, key, opts[key]);
        consoleWebviewLog("set", key, "to", opts[key]);
      }
    }

    try {
      this.wsPath = opts?.wsPath ?? getModPath(getWorkspacePath());
    } catch (err) {
      consoleWebviewLog(err);
      this.wsPath = getWorkspacePath();
    }

    this.initHandle = new Handle().handle;
    this.language = getDisplayLanguageName().name;
  }

  public format(): ModTemplate {
    function _f(mt: ModTemplate, text: string): string {
      for (const attr of Object.keys(mt)) {
        const key = attr as keyof typeof mt;
        let val = mt[key];
        if (typeof val === "string" || typeof val === "number") {
          text = text.replaceAll("${" + key + "}", val.toString());
        }
      }

      return text;
    }

    function _resolveModPath(text: string, wsPath: string): string {
      if (!text.includes(wsPath)) {
        text = path.join(wsPath, text);
      }

      return text;
    }

    function _addFiles(mt: ModTemplate, files: TemplateFile[]) {
      for (let file of files) {
        file.path = _f(mt, _resolveModPath(file.path, mt.wsPath));

        if (file.content.length > 0 && !file.content.includes('"')) {
          file.content = _f(
            mt,
            fs.readFileSync(path.normalize(file.content)).toString(),
          );
        }

        let dup: boolean = false;
        for (let existingFile of mt.modFiles) {
          dup = existingFile.path === file.path;
          if (dup) {
            break;
          }
        }

        if (!dup) {
          mt.modFiles.push(new TemplateFile(file));
        }
      }
    }
    function _addDds(mt: ModTemplate, files: TemplateDds[]) {
      for (const image of files) {
        image.path = _f(mt, _resolveModPath(image.path, mt.wsPath));
        mt.modImages.push(new TemplateDds(image));
      }
    }
    function _addPaths(mt: ModTemplate, folders: TemplateFolder[]) {
      for (const folder of folders) {
        folder.path = _f(mt, _resolveModPath(folder.path, mt.wsPath));
        mt.modPaths.push(new TemplateFolder(folder));
      }
    }

    if (!this.preexists) {
      _addFiles(this, modFiles);
    }

    if (this.assets) {
      _addPaths(this, assetPaths);
    }
    if (this.items) {
      _addFiles(this, itemFiles);
      _addDds(this, itemDds);
    }
    if (this.scripting) {
      _addFiles(this, scriptFiles);
    }

    return this;
  }

  public async setSeVersion() {
    this.seVersion = await getSeVersion();
  }

  public build() {
    if (this.symlinks && !isMacOs()) {
      const gameDataPath = getConf().gameDataPath;
      if (!gameDataPath) {
        vscode.window.showErrorMessage(
          "make sure you set the game data path option in the extension settings !!",
        );

        return;
      }
      for (const link of linkPaths) {
        const fullLinkPath = path.join(this.wsPath, link, this.folder);
        const dataLinkPath = path.join(gameDataPath, link, this.folder);

        for (const p of [
          path.dirname(fullLinkPath),
          path.dirname(fullLinkPath),
        ]) {
          fs.stat(p, (err) => {
            if (err) {
              fs.mkdir(p, { recursive: true }, wvErrLog);
            }
          });
        }

        fs.readlink(dataLinkPath, (err) => {
          if (err) {
            fs.symlink(fullLinkPath, dataLinkPath, "dir", wvErrLog);
          }
        });
      }
    }

    for (const file of this.modFiles) {
      if (file.stats?.isFile()) {
        continue;
      }

      fs.mkdirSync(path.dirname(file.path), { recursive: true });
      fs.writeFileSync(file.path, file.content, { flag: "wx" });
    }

    for (const folder of this.modPaths) {
      if (folder.stats?.isDirectory()) {
        continue;
      }

      fs.mkdir(folder.path, { recursive: true }, wvErrLog);
    }

    for (const image of this.modImages) {
      generateDds(image);
    }

    consoleWebviewLog(
      "mod template for",
      this.name,
      (this.preexists === true ? "re" : "") + "built!",
    );
  }
}

export async function modOptPrompts(
  mo: ModOptions,
): Promise<ModOptions | undefined> {
  if (!mo.name) {
    mo.name =
      (await vscode.window.showInputBox({
        title: "mod name?",
      })) ?? "";
  }

  if (!mo.author) {
    mo.author =
      (await vscode.window.showInputBox({
        title: "author name?",
      })) ?? "";
  }

  if (!mo.name || !mo.author) {
    return undefined;
  }

  let q: string | undefined;
  for (const o of optionPrompts) {
    let key = o.category as keyof ModOptions;
    if (
      key === ModOption[ModOption.symlinks] &&
      (isMacOs() || !getConf().gameDataPath)
    ) {
      continue;
    }
    if (!mo[key]) {
      q = await vscode.window.showQuickPick(["yes", "no"], {
        title: o.category + "?",
        prompt: o.prompt,
      });
      Reflect.set(mo, key, q === "yes");
    }
  }

  return mo;
}

export async function makeModTemplate(): Promise<void> {
  if (getConf().reloadRemind) {
    vscode.window
      .showInformationMessage(
        "if youve already generated a mod template and are wanting to make a new mod template, id recommend reloading the window !!",
        { title: "reload" },
        { title: "nah" },
      )
      .then((val) => {
        if (val?.title === "reload") {
          vscode.commands.executeCommand("workbench.action.reloadWindow");
        }
      });
  }

  let modOpts: ModOptions | undefined = await getModInfo();

  if (
    modOpts.assets &&
    modOpts.scripting &&
    modOpts.items &&
    modOpts.preexists &&
    (modOpts.symlinks || isMacOs())
  ) {
    consoleWebviewLog("mod", modOpts.name, "is fully created!");
    vscode.window.showInformationMessage("mod fully created!");

    return;
  }

  if ((await modOptPrompts(modOpts)) === undefined) {
    return;
  }

  let mt = new ModTemplate(modOpts);
  await mt.setSeVersion();
  mt.format().build();
}
