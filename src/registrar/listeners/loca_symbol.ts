import * as path from "path";
import * as vscode from "vscode";

import { getConf } from "../../utils/config";
import { FileFormats } from "../../utils/ls-formats/formats";
import { replaceLocaSymbols } from "../../utils/xml";

export class Listener {
  setup() {
    vscode.window.onDidChangeTextEditorSelection((e) => {
      if (
        !e ||
        path.extname(e.textEditor.document.fileName).slice(1) !==
          FileFormats[FileFormats.xml] ||
        !e.textEditor.document.getText().includes("<contentList") ||
        !getConf().replaceLocaTagSymbols
      ) {
        return;
      }

      replaceLocaSymbols(e.textEditor);
    });
  }
}
