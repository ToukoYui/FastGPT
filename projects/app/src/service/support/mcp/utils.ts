import { MongoMcpKey } from '@fastgpt/service/support/mcp/schema';
import { CommonErrEnum } from '@fastgpt/global/common/error/code/common';
import { MongoApp } from '@fastgpt/service/core/app/schema';
import { authAppByTmbId } from '@fastgpt/service/support/permission/app/auth';
import { ReadPermissionVal } from '@fastgpt/global/support/permission/constant';
import { getAppLatestVersion } from '@fastgpt/service/core/app/version/controller';
import { type Tool } from '@modelcontextprotocol/sdk/types';
import { FlowNodeTypeEnum } from '@fastgpt/global/core/workflow/node/constant';
import { toolValueTypeList, valueTypeJsonSchemaMap } from '@fastgpt/global/core/workflow/constants';
import { type AppChatConfigType } from '@fastgpt/global/core/app/type';
import { AppTypeEnum } from '@fastgpt/global/core/app/constants';
import { type FlowNodeInputItemType } from '@fastgpt/global/core/workflow/type/io';
import { type toolCallProps } from './type';
import { type AppSchema } from '@fastgpt/global/core/app/type';
import { MCPClient } from '@fastgpt/service/core/app/mcp';
import { getSecretValue } from '@fastgpt/service/common/secret/utils';
import { getRunningUserInfoByTmbId } from '@fastgpt/service/support/user/team/utils';
import { getNanoid } from '@fastgpt/global/common/string/tools';
import { type AIChatItemType, type UserChatItemType } from '@fastgpt/global/core/chat/type';
import {
  serverGetWorkflowToolRunUserQuery,
  updateWorkflowToolInputByVariables
} from '@fastgpt/service/core/app/tool/workflowTool/utils';
import { getWorkflowToolInputsFromStoreNodes } from '@fastgpt/global/core/app/tool/workflowTool/utils';
import {
  ChatItemValueTypeEnum,
  ChatRoleEnum,
  ChatSourceEnum
} from '@fastgpt/global/core/chat/constants';
import {
  getWorkflowEntryNodeIds,
  storeEdges2RuntimeEdges,
  storeNodes2RuntimeNodes
} from '@fastgpt/global/core/workflow/runtime/utils';
import { WORKFLOW_MAX_RUN_TIMES } from '@fastgpt/service/core/workflow/constants';
import { dispatchWorkFlow } from '@fastgpt/service/core/workflow/dispatch';
import { getChatTitleFromChatMessage, removeEmptyUserInput } from '@fastgpt/global/core/chat/utils';
import { saveChat } from '@fastgpt/service/core/chat/saveChat';
import { DispatchNodeResponseKeyEnum } from '@fastgpt/global/core/workflow/runtime/constants';
import { UsageSourceEnum } from '@fastgpt/global/support/wallet/usage/constants';
import { removeDatasetCiteText } from '@fastgpt/global/core/ai/llm/utils';

export const pluginNodes2InputSchema = (
  nodes: { flowNodeType: FlowNodeTypeEnum; inputs: FlowNodeInputItemType[] }[]
) => {
  const pluginInput = nodes.find((node) => node.flowNodeType === FlowNodeTypeEnum.pluginInput);

  const schema: Tool['inputSchema'] = {
    type: 'object',
    properties: {},
    required: []
  };

  pluginInput?.inputs.forEach((input) => {
    const jsonSchema = input.valueType
      ? valueTypeJsonSchemaMap[input.valueType] || toolValueTypeList[0].jsonSchema
      : toolValueTypeList[0].jsonSchema;

    schema.properties![input.key] = {
      ...jsonSchema,
      description: input.description,
      enum: input.enum?.split('\n').filter(Boolean) || undefined
    };

    if (input.required) {
      // @ts-ignore
      schema.required.push(input.key);
    }
  });

  return schema;
};
export const workflow2InputSchema = (chatConfig?: {
  fileSelectConfig?: AppChatConfigType['fileSelectConfig'];
  variables?: AppChatConfigType['variables'];
}) => {
  const schema: Tool['inputSchema'] = {
    type: 'object',
    properties: {
      question: {
        type: 'string',
        description: 'Question from user'
      },
      ...(chatConfig?.fileSelectConfig?.canSelectFile || chatConfig?.fileSelectConfig?.canSelectImg
        ? {
            fileUrlList: {
              type: 'array',
              items: {
                type: 'string'
              },
              description: 'File linkage'
            }
          }
        : {})
    },
    required: ['question']
  };

  chatConfig?.variables?.forEach((item) => {
    const jsonSchema = item.valueType
      ? valueTypeJsonSchemaMap[item.valueType] || toolValueTypeList[0].jsonSchema
      : toolValueTypeList[0].jsonSchema;

    schema.properties![item.key] = {
      ...jsonSchema,
      description: item.description,
      enum: item.enums?.map((enumItem) => enumItem.value) || undefined
    };

    if (item.required) {
      // @ts-ignore
      schema.required!.push(item.key);
    }
  });

  return schema;
};
export const getMcpServerTools = async (key: string): Promise<Tool[]> => {
  const mcp = await MongoMcpKey.findOne({ key }, { apps: 1 }).lean();
  if (!mcp) {
    return Promise.reject(CommonErrEnum.invalidResource);
  }

  // Get app list - includes mcpToolSet type
  const appList = await MongoApp.find(
    {
      _id: { $in: mcp.apps.map((app) => app.appId) },
      type: {
        $in: [
          AppTypeEnum.simple,
          AppTypeEnum.workflow,
          AppTypeEnum.workflowTool,
          AppTypeEnum.mcpToolSet
        ]
      }
    },
    { name: 1, intro: 1, type: 1, modules: 1 }
  ).lean();

  // Filter not permission app
  const permissionAppList = await Promise.all(
    appList.filter(async (app) => {
      try {
        await authAppByTmbId({ tmbId: mcp.tmbId, appId: app._id, per: ReadPermissionVal });
        return true;
      } catch (error) {
        return false;
      }
    })
  );

  // Split into regular apps and toolset apps
  const regularApps = permissionAppList.filter((app) => app.type !== AppTypeEnum.mcpToolSet);
  const toolsetApps = permissionAppList.filter((app) => app.type === AppTypeEnum.mcpToolSet);

  // Get latest version for regular apps
  const versionList = await Promise.all(
    regularApps.map((app) => getAppLatestVersion(app._id, app))
  );

  // Compute tools from regular apps
  const regularTools = versionList.map<Tool>((version, index) => {
    const app = regularApps[index];
    const mcpApp = mcp.apps.find((mcpApp) => String(mcpApp.appId) === String(app._id))!;

    const isPlugin = !!version.nodes.find(
      (node) => node.flowNodeType === FlowNodeTypeEnum.pluginInput
    );

    return {
      name: mcpApp.toolName,
      description: mcpApp.description,
      inputSchema: isPlugin
        ? pluginNodes2InputSchema(version.nodes)
        : workflow2InputSchema(version.chatConfig)
    };
  });

  // Compute tools from mcpToolSet apps - expand all tools in the toolset
  const toolsetTools: Tool[] = toolsetApps.flatMap((app) => {
    const toolList = app.modules?.[0]?.toolConfig?.mcpToolSet?.toolList ?? [];
    return toolList.map<Tool>((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema as Tool['inputSchema']
    }));
  });

  return [...regularTools, ...toolsetTools];
};

// Call tool
export const callMcpServerTool = async ({ key, toolName, inputs }: toolCallProps) => {
  const dispatchApp = async (app: AppSchema, variables: Record<string, any>) => {
    const isPlugin = app.type === AppTypeEnum.workflowTool;

    // Get app latest version
    const { versionId, nodes, edges, chatConfig } = await getAppLatestVersion(app._id, app);

    const userQuestion: UserChatItemType = (() => {
      if (isPlugin) {
        return serverGetWorkflowToolRunUserQuery({
          pluginInputs: getWorkflowToolInputsFromStoreNodes(nodes || app.modules),
          variables
        });
      }

      return {
        obj: ChatRoleEnum.Human,
        value: [
          {
            type: ChatItemValueTypeEnum.text,
            text: {
              content: variables.question
            }
          }
        ]
      };
    })();

    let runtimeNodes = storeNodes2RuntimeNodes(nodes, getWorkflowEntryNodeIds(nodes));
    if (isPlugin) {
      // Assign values to runtimeNodes using variables
      runtimeNodes = updateWorkflowToolInputByVariables(runtimeNodes, variables);
      // Plugin runtime does not need global variables(It has been injected into the pluginInputNode)
      variables = {};
    } else {
      delete variables.question;
      variables.system_fileUrlList = variables.fileUrlList;
      delete variables.fileUrlList;
    }

    const chatId = getNanoid();

    const {
      flowUsages,
      assistantResponses,
      newVariables,
      flowResponses,
      durationSeconds,
      system_memories
    } = await dispatchWorkFlow({
      chatId,
      mode: 'chat',
      usageSource: UsageSourceEnum.mcp,
      runningAppInfo: {
        id: String(app._id),
        name: app.name,
        teamId: String(app.teamId),
        tmbId: String(app.tmbId)
      },
      runningUserInfo: await getRunningUserInfoByTmbId(app.tmbId),
      uid: String(app.tmbId),
      runtimeNodes,
      runtimeEdges: storeEdges2RuntimeEdges(edges),
      variables,
      query: removeEmptyUserInput(userQuestion.value),
      chatConfig,
      histories: [],
      stream: false,
      maxRunTimes: WORKFLOW_MAX_RUN_TIMES
    });

    // Save chat
    const aiResponse: AIChatItemType & { dataId?: string } = {
      obj: ChatRoleEnum.AI,
      value: assistantResponses,
      [DispatchNodeResponseKeyEnum.nodeResponse]: flowResponses,
      memories: system_memories
    };
    const newTitle = isPlugin ? 'Mcp call' : getChatTitleFromChatMessage(userQuestion);
    await saveChat({
      chatId,
      appId: app._id,
      versionId,
      teamId: app.teamId,
      tmbId: app.tmbId,
      nodes,
      appChatConfig: chatConfig,
      variables: newVariables,
      newTitle,
      source: ChatSourceEnum.mcp,
      userContent: userQuestion,
      aiContent: aiResponse,
      durationSeconds
    });

    // Get MCP response type
    let responseContent = (() => {
      if (isPlugin) {
        const output = flowResponses.find(
          (item) => item.moduleType === FlowNodeTypeEnum.pluginOutput
        );
        if (output) {
          return JSON.stringify(output.pluginOutput);
        } else {
          return 'Can not get response from plugin';
        }
      }

      return assistantResponses
        .map((item) => item?.text?.content)
        .filter(Boolean)
        .join('\n');
    })();

    // Format response content
    responseContent = removeDatasetCiteText(responseContent.trim(), false);

    return responseContent;
  };

  const mcp = await MongoMcpKey.findOne({ key }, { apps: 1 }).lean();

  if (!mcp) {
    return Promise.reject(CommonErrEnum.invalidResource);
  }

  // Get app list - includes mcpToolSet type
  const appList = await MongoApp.find({
    _id: { $in: mcp.apps.map((app) => app.appId) },
    type: {
      $in: [
        AppTypeEnum.simple,
        AppTypeEnum.workflow,
        AppTypeEnum.workflowTool,
        AppTypeEnum.mcpToolSet
      ]
    }
  }).lean();

  // First try to match a regular app by toolName
  const regularApp = appList.find((app) => {
    if (app.type === AppTypeEnum.mcpToolSet) return false;
    const mcpApp = mcp.apps.find((mcpApp) => String(mcpApp.appId) === String(app._id))!;
    return toolName === mcpApp.toolName;
  });

  if (regularApp) {
    return await dispatchApp(regularApp, inputs);
  }

  // Try to find the tool in mcpToolSet apps
  for (const toolsetApp of appList.filter((a) => a.type === AppTypeEnum.mcpToolSet)) {
    const mcpToolSet = toolsetApp.modules?.[0]?.toolConfig?.mcpToolSet;
    if (!mcpToolSet) continue;

    const tool = mcpToolSet.toolList?.find((t) => t.name === toolName);
    if (!tool) continue;

    const { url, headerSecret } = mcpToolSet;
    const client = new MCPClient({
      url,
      headers: getSecretValue({ storeSecret: headerSecret })
    });

    const result = await client.toolCall({ toolName, params: inputs });

    // Extract text content from MCP tool call result
    const content = result?.content;
    if (Array.isArray(content)) {
      return content
        .map((item: any) => (item?.type === 'text' ? item.text : JSON.stringify(item)))
        .filter(Boolean)
        .join('\n');
    }
    return typeof result === 'string' ? result : JSON.stringify(result);
  }

  return Promise.reject(CommonErrEnum.missingParams);
};
