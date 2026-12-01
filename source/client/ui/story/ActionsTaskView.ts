/**
 * 3D Foundation Project
 * Copyright 2024 Smithsonian Institution
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import "@ff/ui/Splitter";
import "@ff/ui/Button";

import "./PropertyView";

import CVActionsTask from "../../components/CVActionsTask";
import { TaskView, customElement, html, property } from "../../components/CVTask";
import List from "client/../../libs/ff-ui/source/List";
import { EActionPlayStyle, EActionTrigger, EActionType, IAction, IMediaClip, TActionType } from "client/schema/meta";
//import Notification from "@ff/ui/Notification";
import CVAnnotationView from "client/components/CVAnnotationView";

////////////////////////////////////////////////////////////////////////////////

@customElement("sv-actions-task-view")
export default class ActionsTaskView extends TaskView<CVActionsTask>
{
    protected connected()
    {
        super.connected();
        this.task.on("update", this.onUpdate, this);
    }

    protected disconnected()
    {
        this.task.off("update", this.onUpdate, this);
        super.disconnected();
    }

    protected render()
    {
        if(!this.task.actionManager) {
            return;
        }
        
        const ins = this.task.ins;

        const node = this.activeNode;
        const actionList = node && node.hasComponent(CVAnnotationView) && this.task.actions;

        if (!actionList) {
            return html`<div class="sv-placeholder">Please select a model node to edit its actions.</div>`;
        }

        const accessibilityNotice = ins.type.value === EActionType.PlayAudio && 
            (ins.trigger.value === EActionTrigger.OnTourStep || ins.trigger.value === EActionTrigger.OnLoad) ?
            html`<div class="sv-placeholder" style="color: red">Trigger/Action combination not supported for accessibility.</div>` : null;

        const stateChangeWarning = ins.type.value === EActionType.StateChange && 
            ins.trigger.value === EActionTrigger.OnTourStep ?
            html`<div class="sv-placeholder" style="color: red">CAUTION: We recommend using traditional tour steps for tour-based state changes. 
                State Editor based changes may have unintended consequences.</div>` : null;

        const actionElement = actionList.find((action) => action.id === ins.activeId.value);

        const audioActionView = ins.type.value === EActionType.PlayAudio ? html`
            <sv-property-view .property=${ins.audio}></sv-property-view>
            <sv-property-view .property=${ins.syncWith}></sv-property-view>
        ` : null;
        const videoActionView = ins.type.value === EActionType.PlayVideo ? html`
            <sv-property-view .property=${ins.video}></sv-property-view>
            <sv-property-view .property=${ins.videoLoop}></sv-property-view>
            <sv-property-view .property=${ins.videoMuted}></sv-property-view>
        ` : null;
        const animClamp = ins.style.value === EActionPlayStyle.Single ? html`
            <sv-property-view .property=${ins.clamp}></sv-property-view>
        ` : null;
        const animActionView = ins.type.value === EActionType.PlayAnimation ? html`
            <sv-property-view .property=${ins.style}></sv-property-view>
            <sv-property-view .property=${ins.speed}></sv-property-view>
            <sv-property-view .property=${ins.animation}></sv-property-view>
            ${animClamp}
        ` : null;
        const annoView = ins.trigger.value === EActionTrigger.OnAnnotation ? html`
            <sv-property-view .property=${ins.annotation}></sv-property-view>
        ` : null;
        const stateView = ins.type.value === EActionType.StateChange ? html`
            <sv-property-view .property=${ins.state}></sv-property-view>
        ` : null;
        const annoActionView = ins.type.value === EActionType.ShowAnnotation || ins.type.value === EActionType.HideAnnotation 
            || ins.type.value === EActionType.ToggleAnnotation ? html`
            <sv-property-tags .fixed=${true} .delimiter=${"\x1F"} .property=${ins.actionAnnotation}></sv-property-tags>
        ` : null;
        const tourView = ins.trigger.value === EActionTrigger.OnTourStep ? html`
            <sv-property-view .property=${ins.tour}></sv-property-view>
            <sv-property-view .property=${ins.tourStep}></sv-property-view>
        ` : null;
        const actionEventView = ins.trigger.value === EActionTrigger.OnActionEnd || ins.trigger.value === EActionTrigger.OnActionBegin ? html`
            <sv-property-view .property=${ins.action}></sv-property-view>
        ` : null;
        const actionTargetView = ins.type.value === EActionType.DisableAction || ins.type.value === EActionType.EnableAction ? html`
            <sv-property-view .property=${ins.actionTarget}></sv-property-view>
        ` : null;

        const detailView = actionElement ? html`<div class="ff-scroll-y ff-flex-column sv-detail-view">
            ${stateChangeWarning}
            ${accessibilityNotice}
            <sv-property-view .property=${ins.name}></sv-property-view>
            <sv-property-view .property=${ins.trigger}></sv-property-view>
            ${annoView}
            ${tourView}
            ${actionEventView}
            <sv-property-view .property=${ins.type}></sv-property-view>
            ${audioActionView}
            ${videoActionView}
            ${animActionView}
            ${annoActionView}
            ${stateView}
            ${actionTargetView}
            <sv-property-view .property=${ins.enabled}></sv-property-view>
        </div>` : null;

        return html`<div class="sv-commands">
            <ff-button text="Create" icon="create" @click=${this.onClickCreate}></ff-button>       
            <ff-button text="Delete" icon="trash" ?disabled=${!actionElement} @click=${this.onClickDelete}></ff-button>  
        </div>
        <div class="ff-flex-item-stretch">
            <div class="ff-flex-column ff-fullsize">
                <div class="ff-flex-row ff-group"><div class="sv-panel-header sv-task-item">Name</div><div class="sv-panel-header sv-task-item sv-item-border-l">Type/Trigger</div></div>
                <div class="ff-splitter-section" style="flex-basis: 30%">
                    <div class="ff-scroll-y ff-flex-column">
                        <sv-action-list .data=${actionList} .selectedItem=${actionElement} @select=${this.onSelectAction}></sv-action-list>
                    </div>
                </div>
                <ff-splitter direction="vertical"></ff-splitter>
                <div class="ff-splitter-section" style="flex-basis: 70%">
                    ${detailView}
                </div>
            </div>
        </div>`;
    }

    protected onClickCreate()
    {
        this.task.ins.create.set();
    }

    protected onClickDelete()
    {
        this.task.ins.delete.set();
    }

    protected onSelectAction(event: ISelectActionEvent)
    {
        this.task.ins.activeId.setValue(event.detail.action ? event.detail.action.id : "");
        this.onUpdate();
    }
}

////////////////////////////////////////////////////////////////////////////////

interface ISelectActionEvent extends CustomEvent
{
    target: ActionList;
    detail: {
        action: IAction;
        index: number;
    }
}

@customElement("sv-action-list")
export class ActionList extends List<IAction>
{
    @property({ attribute: false })
    selectedItem: IAction = null;

    protected firstConnected()
    {
        super.firstConnected();
        this.classList.add("sv-action-list");
    }

    protected renderItem(item: IAction)
    {
        return html`<div class="ff-flex-row ff-group ${item.enabled ? "" : "sv-disabled"}"><div class="sv-task-item">${item.name}</div><div class="sv-task-item sv-item-border-l">${item.type}/${item.trigger}</div></div>`;
    }

    protected isItemSelected(item: IAction)
    {
        return item === this.selectedItem;
    }

    protected onClickItem(event: MouseEvent, item: IAction, index: number)
    {
        this.dispatchEvent(new CustomEvent("select", {
            detail: { action: item, index }
        }));
    }

    protected onClickEmpty(event: MouseEvent)
    {
        this.dispatchEvent(new CustomEvent("select", {
            detail: { action: null, index: -1 }
        }));
    }
}
