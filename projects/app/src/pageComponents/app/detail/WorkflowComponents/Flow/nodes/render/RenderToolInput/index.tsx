import React, { useCallback, useMemo, useState } from 'react';
import type { FlowNodeInputItemType } from '@fastgpt/global/core/workflow/type/io.d';
import {
  Box,
  Button,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  TableContainer,
  HStack
} from '@chakra-ui/react';
import { useTranslation } from 'next-i18next';
import MyIcon from '@fastgpt/web/components/common/Icon';
import dynamic from 'next/dynamic';
import { defaultEditFormData } from './EditFieldModal';
import { useContextSelector } from 'use-context-selector';
import IOTitle from '../../../components/IOTitle';
import { SmallAddIcon, ChevronRightIcon, ChevronDownIcon } from '@chakra-ui/icons';
import { FlowNodeInputTypeEnum } from '@fastgpt/global/core/workflow/node/constant';
import { useMemoEnhance } from '@fastgpt/web/hooks/useMemoEnhance';
import { WorkflowUtilsContext } from '../../../../context/workflowUtilsContext';
import { WorkflowActionsContext } from '../../../../context/workflowActionsContext';
const EditFieldModal = dynamic(() => import('./EditFieldModal'));

const ToolInputRow = ({
  item,
  depth = 0,
  dynamicInput,
  nodeId,
  onEdit,
  onDelete
}: {
  item: FlowNodeInputItemType;
  depth?: number;
  dynamicInput?: FlowNodeInputItemType;
  nodeId: string;
  onEdit: (item: FlowNodeInputItemType) => void;
  onDelete: (key: string) => void;
}) => {
  const [expanded, setExpanded] = useState(false);
  const hasChildren = item.children && item.children.length > 0;

  return (
    <>
      <Tr position={'relative'} whiteSpace={'pre-wrap'} wordBreak={'break-all'}>
        <Td>
          <HStack spacing={1} pl={`${depth * 20}px`}>
            {hasChildren ? (
              <Box
                as="span"
                cursor={'pointer'}
                onClick={() => setExpanded(!expanded)}
                display="inline-flex"
                alignItems="center"
                flexShrink={0}
              >
                {expanded ? <ChevronDownIcon boxSize={4} /> : <ChevronRightIcon boxSize={4} />}
              </Box>
            ) : (
              depth > 0 && <Box as="span" w="16px" flexShrink={0} />
            )}
            <Box as="span">{item.key}</Box>
          </HStack>
        </Td>
        <Td>{item.toolDescription}</Td>
        <Td>{item.required ? '✔' : ''}</Td>
        {dynamicInput && depth === 0 && (
          <Td whiteSpace={'nowrap'}>
            <MyIcon
              mr={3}
              name={'common/settingLight'}
              w={'16px'}
              cursor={'pointer'}
              onClick={() => onEdit(item)}
            />
            <MyIcon
              name={'delete'}
              w={'16px'}
              cursor={'pointer'}
              onClick={() => onDelete(item.key)}
            />
          </Td>
        )}
        {dynamicInput && depth > 0 && <Td />}
      </Tr>
      {expanded &&
        hasChildren &&
        item.children!.map((child, idx) => (
          <ToolInputRow
            key={`${item.key}-${idx}`}
            item={child}
            depth={depth + 1}
            dynamicInput={dynamicInput}
            nodeId={nodeId}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        ))}
    </>
  );
};

const RenderToolInput = ({
  nodeId,
  inputs
}: {
  nodeId: string;
  inputs: FlowNodeInputItemType[];
}) => {
  const { t } = useTranslation();
  const onChangeNode = useContextSelector(WorkflowActionsContext, (v) => v.onChangeNode);
  const splitToolInputs = useContextSelector(WorkflowUtilsContext, (ctx) => ctx.splitToolInputs);
  const { toolInputs } = useMemoEnhance(
    () => splitToolInputs(inputs, nodeId),
    [inputs, nodeId, splitToolInputs]
  );

  const dynamicInput = useMemo(() => {
    return inputs.find((item) => item.renderTypeList[0] === FlowNodeInputTypeEnum.addInputParam);
  }, [inputs]);

  const [editField, setEditField] = useState<FlowNodeInputItemType>();

  const handleDelete = useCallback(
    (key: string) => {
      onChangeNode({
        nodeId,
        type: 'delInput',
        key
      });
    },
    [nodeId, onChangeNode]
  );

  return (
    <>
      <HStack mb={2} justifyContent={'space-between'}>
        <IOTitle text={t('workflow:tool_input')} mb={0} />
        {dynamicInput && (
          <Button
            variant={'whiteBase'}
            leftIcon={<SmallAddIcon />}
            iconSpacing={1}
            size={'sm'}
            onClick={() => setEditField(defaultEditFormData)}
          >
            {t('common:add_new')}
          </Button>
        )}
      </HStack>

      <Box borderRadius={'md'} overflow={'hidden'} border={'base'}>
        <TableContainer>
          <Table bg={'white'}>
            <Thead>
              <Tr>
                <Th>{t('common:item_name')}</Th>
                <Th>{t('common:item_description')}</Th>
                <Th>{t('common:required')}</Th>
                {dynamicInput && <Th></Th>}
              </Tr>
            </Thead>
            <Tbody>
              {toolInputs.map((item, index) => (
                <ToolInputRow
                  key={index}
                  item={item}
                  dynamicInput={dynamicInput}
                  nodeId={nodeId}
                  onEdit={setEditField}
                  onDelete={handleDelete}
                />
              ))}
            </Tbody>
          </Table>
        </TableContainer>
      </Box>

      {!!editField && (
        <EditFieldModal
          defaultValue={editField}
          nodeId={nodeId}
          onClose={() => setEditField(undefined)}
        />
      )}
    </>
  );
};

export default React.memo(RenderToolInput);
